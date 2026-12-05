import express from 'express';
import {
  addProduct,
  getAllProducts,
  getProductById,
  updateProduct,
  deleteProduct,
} from '../controllers/productController.js';
import { protect, authorizeRoles } from '../middleware/authMiddleware.js';
import { USER_ROLES } from '../models/User.js';

const router = express.Router();

// View products (Admin & Sales Executive)
router.get(
  '/',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  getAllProducts
);
router.get(
  '/:id',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  getProductById
);

// Manage products (Admin only)
router.post('/', protect, authorizeRoles(USER_ROLES.ADMIN), addProduct);
router.put('/:id', protect, authorizeRoles(USER_ROLES.ADMIN), updateProduct);
router.delete('/:id', protect, authorizeRoles(USER_ROLES.ADMIN), deleteProduct);

export default router;
