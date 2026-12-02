import jwt from 'jsonwebtoken';
import User, { USER_ROLES, normalizeRole } from '../models/User.js';

function signToken(user) {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    const err = new Error('JWT_SECRET is not configured on the server.');
    err.statusCode = 500;
    throw err;
  }

  return jwt.sign(
    {
      id: user._id.toString(),
      role: user.role,
    },
    jwtSecret,
    { expiresIn: '7d' }
  );
}

function sanitizeUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    username: user.username || null,
    role: user.role,
    title: user.title || '',
    phone: user.phone || '',
    department: user.department || '',
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

/**
 * POST /api/auth/register
 * Registers a new Sales Executive (default) or bootstraps the initial Admin.
 * Creating additional Admin accounts requires an authenticated Admin token.
 */
export async function registerUser(req, res) {
  try {
    const { name, email, username, password, role, title, phone, department } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Name is required.' });
    }
    if (!email || !String(email).trim()) {
      return res.status(400).json({ success: false, message: 'Email is required.' });
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password is required and must be at least 6 characters long.',
      });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const emailRegex = /^\S+@\S+\.\S+$/;
    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }

    let targetRole = USER_ROLES.SALES_EXECUTIVE;
    if (role !== undefined && role !== null && String(role).trim() !== '') {
      const parsedRole = normalizeRole(role);
      if (!parsedRole) {
        return res.status(400).json({
          success: false,
          message: 'Invalid role. Allowed roles are ADMIN and SALES_EXECUTIVE.',
        });
      }
      targetRole = parsedRole;
    }

    if (targetRole === USER_ROLES.ADMIN) {
      const adminCount = await User.countDocuments({ role: USER_ROLES.ADMIN });
      const isRequesterAdmin = req.user?.role === USER_ROLES.ADMIN;
      if (adminCount > 0 && !isRequesterAdmin) {
        return res.status(403).json({
          success: false,
          message: 'Admin account registration requires an authenticated Administrator.',
        });
      }
    }

    const existingEmail = await User.findOne({ email: normalizedEmail });
    if (existingEmail) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists.',
      });
    }

    const normalizedUsername =
      username && String(username).trim() ? String(username).trim().toLowerCase() : undefined;

    if (normalizedUsername) {
      const existingUsername = await User.findOne({ username: normalizedUsername });
      if (existingUsername) {
        return res.status(409).json({
          success: false,
          message: 'An account with this username already exists.',
        });
      }
    }

    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      username: normalizedUsername,
      password,
      role: targetRole,
      title: title ? String(title).trim() : '',
      phone: phone ? String(phone).trim() : '',
      department: department ? String(department).trim() : '',
    });

    const token = signToken(user);

    return res.status(201).json({
      success: true,
      message: 'User registered successfully.',
      token,
      user: sanitizeUser(user),
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'A user with that email or username already exists.',
      });
    }
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid user input.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Unable to register user.',
    });
  }
}

async function performLogin(req, res, enforcedRole = null) {
  try {
    const { email, username, identifier, password, role } = req.body || {};
    const loginIdentifier = identifier || email || username;

    if (!loginIdentifier || !String(loginIdentifier).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Email or username is required.',
      });
    }
    if (!password || typeof password !== 'string' || !password.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Password is required.',
      });
    }

    let expectedRole = enforcedRole;
    if (!expectedRole && role !== undefined && role !== null && String(role).trim() !== '') {
      expectedRole = normalizeRole(role);
      if (!expectedRole) {
        return res.status(400).json({
          success: false,
          message: 'Invalid role selection. Allowed roles are ADMIN and SALES_EXECUTIVE.',
        });
      }
    }

    const cleanedIdentifier = String(loginIdentifier).trim().toLowerCase();
    const user = await User.findOne({
      $or: [{ email: cleanedIdentifier }, { username: cleanedIdentifier }],
    }).select('+password');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials. Please check your email/username and password.',
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: 'This account is inactive. Please contact an administrator.',
      });
    }

    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials. Please check your email/username and password.',
      });
    }

    if (expectedRole && user.role !== expectedRole) {
      return res.status(403).json({
        success: false,
        message: `Access denied. This account does not have ${expectedRole} permissions.`,
      });
    }

    const token = signToken(user);

    return res.status(200).json({
      success: true,
      message: 'Login successful.',
      token,
      user: sanitizeUser(user),
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Unable to complete login.',
    });
  }
}

/**
 * POST /api/auth/login
 */
export async function login(req, res) {
  return performLogin(req, res, null);
}

/**
 * POST /api/auth/admin/login
 */
export async function loginAdmin(req, res) {
  return performLogin(req, res, USER_ROLES.ADMIN);
}

/**
 * POST /api/auth/sales-executive/login
 */
export async function loginSalesExecutive(req, res) {
  return performLogin(req, res, USER_ROLES.SALES_EXECUTIVE);
}

/**
 * POST /api/auth/logout
 * Frontend-compatible logout endpoint; client clears stored JWT session.
 */
export function logout(_req, res) {
  return res.status(200).json({
    success: true,
    message: 'Logged out successfully.',
  });
}

/**
 * GET /api/auth/me
 * Returns the authenticated user profile.
 */
export function getCurrentUser(req, res) {
  return res.status(200).json({
    success: true,
    user: sanitizeUser(req.user),
  });
}

/**
 * GET /api/auth/users
 * Admin-only endpoint to list all portal users (password hashes excluded).
 */
export async function listUsers(_req, res) {
  try {
    const users = await User.find().sort({ createdAt: -1 });
    return res.status(200).json({
      success: true,
      count: users.length,
      users: users.map(sanitizeUser),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve users.',
    });
  }
}

/**
 * POST /api/auth/admin/reset-password
 * Development-only password reset for an existing Admin account.
 * Relies on UserSchema's bcryptjs pre('save') hook and never creates duplicate Admins.
 */
export async function resetAdminPassword(req, res) {
  try {
    const nodeEnv = (process.env.NODE_ENV || '').trim();
    if (nodeEnv !== 'development') {
      return res.status(403).json({
        success: false,
        message: 'Admin password reset endpoint is disabled outside development mode.',
      });
    }

    const { email, newPassword } = req.body || {};

    if (!email || !String(email).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Registered Admin email is required.',
      });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const emailRegex = /^\S+@\S+\.\S+$/;
    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.',
      });
    }

    if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'New password is required and must be at least 6 characters long.',
      });
    }

    const adminUser = await User.findOne({
      email: normalizedEmail,
      role: USER_ROLES.ADMIN,
    });

    if (!adminUser) {
      return res.status(404).json({
        success: false,
        message: 'No existing Admin account found for that email address.',
      });
    }

    if (adminUser.isActive === false) {
      return res.status(403).json({
        success: false,
        message: 'This Admin account is inactive.',
      });
    }

    adminUser.password = newPassword;
    await adminUser.save();

    return res.status(200).json({
      success: true,
      message: 'Admin password reset successfully.',
      user: sanitizeUser(adminUser),
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid password input.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Unable to reset Admin password.',
    });
  }
}
