import express from 'express';
import {
  getAllInventory,
  getProductInventory,
  updateProductInventory,
} from '../controllers/inventoryController.js';
import { protect, authorizeRoles } from '../middleware/authMiddleware.js';
import { USER_ROLES } from '../models/User.js';

const router = express.Router();

// View inventory (Admin & Sales Executive)
router.get(
  '/',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  getAllInventory
);
router.get(
  '/:productId',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  getProductInventory
);

// Update inventory (Admin only)
router.put('/:productId', protect, authorizeRoles(USER_ROLES.ADMIN), updateProductInventory);
router.patch('/:productId', protect, authorizeRoles(USER_ROLES.ADMIN), updateProductInventory);

export default router;
