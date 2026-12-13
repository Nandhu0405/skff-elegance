import express from 'express';
import {
  createOrder,
  getAllOrders,
  getOrderById,
  updateOrder,
  updateOrderStatus,
  getOrderTracking,
  updateOrderTracking,
} from '../controllers/orderController.js';
import { protect, authorizeRoles } from '../middleware/authMiddleware.js';
import { USER_ROLES } from '../models/User.js';

const router = express.Router();

// Create & view orders (Admin & Sales Executive; Sales Executive sees only their own orders)
router.post(
  '/',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  createOrder
);
router.get(
  '/',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  getAllOrders
);
router.get(
  '/:id',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  getOrderById
);
router.get(
  '/:id/tracking',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  getOrderTracking
);

// Update order, status & tracking (Admin only)
router.put('/:id', protect, authorizeRoles(USER_ROLES.ADMIN), updateOrder);
router.patch('/:id/status', protect, authorizeRoles(USER_ROLES.ADMIN), updateOrderStatus);
router.patch('/:id/tracking', protect, authorizeRoles(USER_ROLES.ADMIN), updateOrderTracking);

export default router;
