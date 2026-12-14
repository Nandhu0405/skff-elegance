import express from 'express';
import {
  registerUser,
  login,
  loginAdmin,
  loginSalesExecutive,
  logout,
  getCurrentUser,
  listUsers,
  resetAdminPassword,
} from '../controllers/authController.js';
import {
  protect,
  authorizeRoles,
  requireDevAdminResetAccess,
} from '../middleware/authMiddleware.js';
import {
  loginRateLimiter,
  registerRateLimiter,
} from '../middleware/rateLimitMiddleware.js';
import { USER_ROLES } from '../models/User.js';

const router = express.Router();

// Registration (Admin-only Sales Executive creation) & Login
router.post(
  '/register',
  registerRateLimiter,
  protect,
  authorizeRoles(USER_ROLES.ADMIN),
  registerUser
);
router.post('/login', loginRateLimiter, login);
router.post('/admin/login', loginRateLimiter, loginAdmin);
router.post('/sales-executive/login', loginRateLimiter, loginSalesExecutive);

// Development-only protected Admin password reset
router.post('/admin/reset-password', requireDevAdminResetAccess, resetAdminPassword);

// Authenticated logout (revokes the active JWT session)
router.post('/logout', protect, logout);

// Authenticated user session profile
router.get('/me', protect, getCurrentUser);

// Admin-only user management view
router.get('/users', protect, authorizeRoles(USER_ROLES.ADMIN), listUsers);

export default router;
