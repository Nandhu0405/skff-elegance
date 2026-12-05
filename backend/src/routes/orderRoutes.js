import express from 'express';
import {
  createOrder,
  getAllOrders,
  getOrderById,
  updateOrder,
  updateOrderStatus,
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

// Update order & status (Admin only)
router.put('/:id', protect, authorizeRoles(USER_ROLES.ADMIN), updateOrder);
router.patch('/:id/status', protect, authorizeRoles(USER_ROLES.ADMIN), updateOrderStatus);

export default router;
