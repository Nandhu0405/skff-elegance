import express from 'express';
import {
  createQuotation,
  getAllQuotations,
  getQuotationById,
  updateQuotation,
  updateQuotationStatus,
} from '../controllers/quotationController.js';
import { protect, authorizeRoles } from '../middleware/authMiddleware.js';
import { USER_ROLES } from '../models/User.js';

const router = express.Router();

// Create & view quotations (Admin & Sales Executive; Sales Executive sees only their own requests)
router.post(
  '/',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  createQuotation
);
router.get(
  '/',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  getAllQuotations
);
router.get(
  '/:id',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  getQuotationById
);

// Review & pricing updates (Admin only)
router.put('/:id', protect, authorizeRoles(USER_ROLES.ADMIN), updateQuotation);

// Status updates (Admin: full workflow; Sales Executive: own QUOTED -> ACCEPTED/REJECTED)
router.patch(
  '/:id/status',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  updateQuotationStatus
);

export default router;
