import express from 'express';
import {
  createSampleRequest,
  getAllSampleRequests,
  getSampleRequestById,
  updateSampleRequest,
  updateSampleRequestStatus,
  cancelSampleRequest,
} from '../controllers/sampleRequestController.js';
import { protect, authorizeRoles } from '../middleware/authMiddleware.js';
import { USER_ROLES } from '../models/User.js';

const router = express.Router();

// Create & view sample requests (Admin & Sales Executive; Sales Executive sees only own requests)
router.post(
  '/',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  createSampleRequest
);
router.get(
  '/',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  getAllSampleRequests
);
router.get(
  '/:id',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  getSampleRequestById
);

// Cancel eligible sample request (Sales Executive own request or Admin, while NEW or UNDER_REVIEW)
router.patch(
  '/:id/cancel',
  protect,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SALES_EXECUTIVE),
  cancelSampleRequest
);

// Admin-only review, notes & status management
router.put('/:id', protect, authorizeRoles(USER_ROLES.ADMIN), updateSampleRequest);
router.patch('/:id/status', protect, authorizeRoles(USER_ROLES.ADMIN), updateSampleRequestStatus);

export default router;
