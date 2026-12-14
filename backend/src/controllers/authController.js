import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import User, { USER_ROLES, normalizeRole, validatePassword } from '../models/User.js';
import RevokedToken from '../models/RevokedToken.js';
import { parsePaginationParams, buildPaginationMeta } from '../utils/pagination.js';
import { TEXT_LIMITS, validateTextField } from '../utils/textValidation.js';

function signToken(user) {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    const err = new Error('JWT_SECRET is not configured on the server.');
    err.statusCode = 500;
    throw err;
  }

  const canonicalRole = normalizeRole(user.role) || user.role;

  return jwt.sign(
    {
      id: user._id.toString(),
      role: canonicalRole,
      tokenVersion: user.tokenVersion ?? 0,
      jti: crypto.randomUUID(),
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
    role: normalizeRole(user.role) || user.role,
    title: user.title || '',
    phone: user.phone || '',
    department: user.department || '',
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

/**
 * POST /api/auth/register
 * Admin-only: Registers a new SALES_EXECUTIVE account.
 * Public registration and ADMIN account creation via this endpoint are disabled.
 */
export async function registerUser(req, res) {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      });
    }

    if (normalizeRole(req.user.role) !== USER_ROLES.ADMIN) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Only Administrators can register new Sales Executive accounts.',
      });
    }

    const { name, email, username, password, role, title, phone, department } = req.body || {};

    const nameCheck = validateTextField(name, 'Name', TEXT_LIMITS.USER_NAME, { required: true });
    if (nameCheck.error) {
      return res.status(400).json({ success: false, message: nameCheck.error });
    }
    const emailCheck = validateTextField(email, 'Email', TEXT_LIMITS.EMAIL, { required: true });
    if (emailCheck.error) {
      return res.status(400).json({ success: false, message: emailCheck.error });
    }
    const usernameCheck = validateTextField(username, 'Username', TEXT_LIMITS.USERNAME, {
      allowEmpty: true,
    });
    if (usernameCheck.error) {
      return res.status(400).json({ success: false, message: usernameCheck.error });
    }
    const titleCheck = validateTextField(title, 'Title', TEXT_LIMITS.USER_TITLE, {
      allowEmpty: true,
    });
    if (titleCheck.error) {
      return res.status(400).json({ success: false, message: titleCheck.error });
    }
    const phoneCheck = validateTextField(phone, 'Phone', TEXT_LIMITS.PHONE, {
      allowEmpty: true,
    });
    if (phoneCheck.error) {
      return res.status(400).json({ success: false, message: phoneCheck.error });
    }
    const departmentCheck = validateTextField(department, 'Department', TEXT_LIMITS.DEPARTMENT, {
      allowEmpty: true,
    });
    if (departmentCheck.error) {
      return res.status(400).json({ success: false, message: departmentCheck.error });
    }

    const passwordCheck = validatePassword(password);
    if (!passwordCheck.valid) {
      return res.status(400).json({
        success: false,
        message: passwordCheck.message,
      });
    }

    const normalizedEmail = emailCheck.value.toLowerCase();
    const emailRegex = /^\S+@\S+\.\S+$/;
    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }

    if (role !== undefined && role !== null && (typeof role !== 'string' || role.trim() !== '')) {
      const parsedRole = normalizeRole(role);
      if (!parsedRole) {
        return res.status(400).json({
          success: false,
          message: 'Invalid role. Only SALES_EXECUTIVE accounts can be registered.',
        });
      }
      if (parsedRole !== USER_ROLES.SALES_EXECUTIVE) {
        return res.status(403).json({
          success: false,
          message: 'Privilege escalation blocked. Cannot create ADMIN accounts via registration.',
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
      usernameCheck.value ? usernameCheck.value.toLowerCase() : undefined;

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
      name: nameCheck.value,
      email: normalizedEmail,
      username: normalizedUsername,
      password,
      role: USER_ROLES.SALES_EXECUTIVE,
      title: titleCheck.value ?? '',
      phone: phoneCheck.value ?? '',
      department: departmentCheck.value ?? '',
    });

    return res.status(201).json({
      success: true,
      message: 'Sales Executive registered successfully.',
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

    if (!loginIdentifier || typeof loginIdentifier !== 'string' || !loginIdentifier.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Email or username is required.',
      });
    }
    if (loginIdentifier.trim().length > TEXT_LIMITS.EMAIL) {
      return res.status(400).json({
        success: false,
        message: `Email or username cannot exceed ${TEXT_LIMITS.EMAIL} characters.`,
      });
    }
    if (!password || typeof password !== 'string' || !password.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Password is required.',
      });
    }

    let expectedRole = enforcedRole;
    if (!expectedRole && role !== undefined && role !== null && (typeof role !== 'string' || role.trim() !== '')) {
      expectedRole = normalizeRole(role);
      if (!expectedRole) {
        return res.status(400).json({
          success: false,
          message: 'Invalid role selection. Allowed roles are ADMIN and SALES_EXECUTIVE.',
        });
      }
    }

    const cleanedIdentifier = loginIdentifier.trim().toLowerCase();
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

    const userRole = normalizeRole(user.role);
    if (!userRole || (expectedRole && userRole !== expectedRole)) {
      return res.status(403).json({
        success: false,
        message: expectedRole
          ? `Access denied. This account does not have ${expectedRole} permissions.`
          : 'Access denied. User account has an invalid role.',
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
 * Revokes the caller's active JWT session token in MongoDB.
 */
export async function logout(req, res) {
  try {
    const jti = req.tokenPayload?.jti;
    const exp = req.tokenPayload?.exp;

    if (jti) {
      const expiresAt = exp
        ? new Date(exp * 1000)
        : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      await RevokedToken.updateOne(
        { tokenId: jti },
        {
          $setOnInsert: {
            tokenId: jti,
            user: req.user._id,
            expiresAt,
          },
        },
        { upsert: true }
      );
    } else if (req.user) {
      // Fallback for legacy tokens issued without a jti claim
      req.user.tokenVersion = (req.user.tokenVersion ?? 0) + 1;
      await req.user.save();
    }

    return res.status(200).json({
      success: true,
      message: 'Logged out successfully.',
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Unable to complete logout.',
    });
  }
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
export async function listUsers(req, res) {
  try {
    const pagination = parsePaginationParams(req.query);
    if (pagination.error) {
      return res.status(400).json({ success: false, message: pagination.error });
    }

    const [totalRecords, users] = await Promise.all([
      User.countDocuments(),
      User.find()
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
    ]);

    return res.status(200).json({
      success: true,
      count: users.length,
      pagination: buildPaginationMeta({
        totalRecords,
        page: pagination.page,
        limit: pagination.limit,
      }),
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

    const emailCheck = validateTextField(email, 'Registered Admin email', TEXT_LIMITS.EMAIL, {
      required: true,
    });
    if (emailCheck.error) {
      return res.status(400).json({
        success: false,
        message: emailCheck.error,
      });
    }

    const normalizedEmail = emailCheck.value.toLowerCase();
    const emailRegex = /^\S+@\S+\.\S+$/;
    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.',
      });
    }

    const passwordCheck = validatePassword(newPassword);
    if (!passwordCheck.valid) {
      return res.status(400).json({
        success: false,
        message: passwordCheck.message,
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
    adminUser.tokenVersion = (adminUser.tokenVersion ?? 0) + 1;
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
