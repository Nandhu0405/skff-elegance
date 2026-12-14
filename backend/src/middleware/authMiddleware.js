import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import User, { normalizeRole } from '../models/User.js';
import RevokedToken from '../models/RevokedToken.js';

function extractBearerToken(authHeader) {
  if (!authHeader || typeof authHeader !== 'string') return null;
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

async function resolveSessionFromToken(token) {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    const err = new Error('JWT_SECRET is not configured on the server.');
    err.statusCode = 500;
    throw err;
  }

  const decoded = jwt.verify(token, jwtSecret);
  const user = await User.findById(decoded.id);

  if (!user || !user.isActive) {
    return null;
  }

  const canonicalRole = normalizeRole(user.role);
  if (!canonicalRole) {
    return null;
  }
  // Normalize in memory without mutating persisted user documents
  user.role = canonicalRole;

  if ((decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
    return null;
  }

  if (decoded.jti) {
    const revoked = await RevokedToken.exists({ tokenId: decoded.jti });
    if (revoked) {
      return null;
    }
  }

  return { user, decoded };
}

/**
 * Verifies JWT Bearer token and attaches the authenticated user to req.user.
 */
export async function protect(req, res, next) {
  try {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please provide a valid Bearer token.',
      });
    }

    const session = await resolveSessionFromToken(token);
    if (!session) {
      return res.status(401).json({
        success: false,
        message: 'Invalid, revoked, or inactive user session.',
      });
    }

    req.user = session.user;
    req.tokenPayload = session.decoded;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Session token has expired. Please log in again.',
      });
    }
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        message: 'Invalid authentication token.',
      });
    }
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Authentication verification failed.',
    });
  }
}

/**
 * Attaches req.user if a valid Bearer token is provided; otherwise continues anonymously.
 */
export async function optionalAuth(req, _res, next) {
  try {
    const token = extractBearerToken(req.headers.authorization);
    if (token) {
      const session = await resolveSessionFromToken(token);
      if (session) {
        req.user = session.user;
        req.tokenPayload = session.decoded;
      }
    }
  } catch {
    // Ignore invalid optional tokens
  }
  next();
}

/**
 * Restricts route access to users whose role matches one of the allowed roles.
 */
export function authorizeRoles(...allowedRoles) {
  const normalizedAllowed = allowedRoles
    .map((role) => normalizeRole(role) || String(role).trim().toUpperCase())
    .filter(Boolean);

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      });
    }

    const userRole = normalizeRole(req.user.role);
    if (!userRole || !normalizedAllowed.includes(userRole)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You do not have permission to perform this action.',
      });
    }

    next();
  };
}

/**
 * Protects the development-only Admin password reset endpoint.
 * Disabled in production/non-development environments and requires ADMIN_RESET_KEY.
 */
export function requireDevAdminResetAccess(req, res, next) {
  const nodeEnv = (process.env.NODE_ENV || '').trim();
  if (nodeEnv !== 'development') {
    return res.status(403).json({
      success: false,
      message: 'Admin password reset endpoint is disabled outside development mode.',
    });
  }

  const expectedKey = typeof process.env.ADMIN_RESET_KEY === 'string'
    ? process.env.ADMIN_RESET_KEY.trim()
    : '';
  if (!expectedKey) {
    return res.status(503).json({
      success: false,
      message: 'Admin reset key is not configured for development.',
    });
  }

  const rawHeader = req.get('x-admin-reset-key');
  const providedKey = typeof rawHeader === 'string' ? rawHeader.trim() : '';
  if (!providedKey) {
    return res.status(401).json({
      success: false,
      message: 'Authorization header x-admin-reset-key is required.',
    });
  }

  const expectedBuf = Buffer.from(expectedKey, 'utf8');
  const providedBuf = Buffer.from(providedKey, 'utf8');

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return res.status(403).json({
      success: false,
      message: 'Invalid admin reset key.',
    });
  }

  next();
}
