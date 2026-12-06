import express from 'express';
import {
  addToWishlist,
  getMyWishlist,
  removeFromWishlist,
} from '../controllers/wishlistController.js';
import { protect, authorizeRoles } from '../middleware/authMiddleware.js';
import { USER_ROLES } from '../models/User.js';

const router = express.Router();

// Own-wishlist management (Sales Executive & Admin, strictly scoped to req.user._id)
router.post(
  '/',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  addToWishlist
);
router.get(
  '/',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  getMyWishlist
);
router.delete(
  '/:productId',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  removeFromWishlist
);

export default router;
