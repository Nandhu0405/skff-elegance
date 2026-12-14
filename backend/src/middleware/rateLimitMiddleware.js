import { rateLimit } from 'express-rate-limit';

const DEFAULT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_LIMIT = 10;

export function createAuthRateLimiter({
  windowMs = DEFAULT_WINDOW_MS,
  limit = DEFAULT_LIMIT,
  skipSuccessfulRequests = false,
  message = 'Too many authentication attempts from this IP. Please try again after 15 minutes.',
} = {}) {
  return rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      return res.status(429).json({
        success: false,
        message,
      });
    },
  });
}

// Counts failed login attempts (valid logins do not lock out legitimate dev/test users)
export const loginRateLimiter = createAuthRateLimiter({
  skipSuccessfulRequests: true,
  message: 'Too many failed login attempts from this IP. Please try again after 15 minutes.',
});

// Limits repeated registration requests per IP
export const registerRateLimiter = createAuthRateLimiter({
  skipSuccessfulRequests: false,
  message: 'Too many registration requests from this IP. Please try again after 15 minutes.',
});
