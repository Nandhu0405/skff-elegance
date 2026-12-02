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
  optionalAuth,
  authorizeRoles,
  requireDevAdminResetAccess,
} from '../middleware/authMiddleware.js';
import { USER_ROLES } from '../models/User.js';

const router = express.Router();

// Registration & Login
router.post('/register', optionalAuth, registerUser);
router.post('/login', login);
router.post('/admin/login', loginAdmin);
router.post('/sales-executive/login', loginSalesExecutive);

// Development-only protected Admin password reset
router.post('/admin/reset-password', requireDevAdminResetAccess, resetAdminPassword);

// Frontend-compatible logout
router.post('/logout', logout);

// Authenticated user session profile
router.get('/me', protect, getCurrentUser);

// Admin-only user management view
router.get('/users', protect, authorizeRoles(USER_ROLES.ADMIN), listUsers);

export default router;
