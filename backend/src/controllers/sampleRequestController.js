import crypto from 'crypto';
import mongoose from 'mongoose';
import SampleRequest, {
  SAMPLE_REQUEST_STATUSES,
  ALLOWED_SAMPLE_TRANSITIONS,
  normalizeSampleRequestStatus,
} from '../models/SampleRequest.js';
import Product from '../models/Product.js';
import { USER_ROLES } from '../models/User.js';
import {
  notifyAdminNewSampleRequest,
  notifySalesExecutiveSampleStatus,
} from '../services/emailService.js';
import { parsePaginationParams, buildPaginationMeta } from '../utils/pagination.js';
import {
  TEXT_LIMITS,
  validateTextField,
  parsePositiveIntegerInput,
} from '../utils/textValidation.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function generateSampleRequestNumber() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `SAMPLE-${datePart}-${randomPart}`;
}

/**
 * POST /api/sample-requests
 * Admin & Sales Executive: Create a new sample request (status starts as NEW; never deducts inventory).
 */
export async function createSampleRequest(req, res) {
  try {
    const body = req.body || {};
    const customerName = body.customerName;
    const customerEmail = body.customerEmail !== undefined ? body.customerEmail : body.email;
    const customerPhone = body.customerPhone !== undefined ? body.customerPhone : body.phone;
    const companyName = body.companyName;
    const deliveryAddress =
      body.deliveryAddress !== undefined ? body.deliveryAddress : body.shippingAddress;
    const items = body.items;
    const requestNotes = body.requestNotes !== undefined ? body.requestNotes : body.notes;

    const nameCheck = validateTextField(customerName, 'customerName', TEXT_LIMITS.CUSTOMER_NAME, {
      required: true,
    });
    if (nameCheck.error) {
      return res.status(400).json({ success: false, message: nameCheck.error });
    }
    const emailCheck = validateTextField(customerEmail, 'customerEmail', TEXT_LIMITS.EMAIL, {
      required: true,
    });
    if (emailCheck.error) {
      return res.status(400).json({ success: false, message: emailCheck.error });
    }
    const normalizedEmail = emailCheck.value.toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid customerEmail.' });
    }
    const phoneCheck = validateTextField(customerPhone, 'customerPhone', TEXT_LIMITS.PHONE, {
      required: true,
    });
    if (phoneCheck.error) {
      return res.status(400).json({ success: false, message: phoneCheck.error });
    }
    const companyCheck = validateTextField(companyName, 'companyName', TEXT_LIMITS.COMPANY_NAME, {
      allowEmpty: true,
    });
    if (companyCheck.error) {
      return res.status(400).json({ success: false, message: companyCheck.error });
    }
    const addressCheck = validateTextField(
      deliveryAddress,
      'deliveryAddress',
      TEXT_LIMITS.DELIVERY_ADDRESS,
      { required: true }
    );
    if (addressCheck.error) {
      return res.status(400).json({ success: false, message: addressCheck.error });
    }
    const requestNotesCheck = validateTextField(
      requestNotes,
      'requestNotes',
      TEXT_LIMITS.NOTES,
      { allowEmpty: true }
    );
    if (requestNotesCheck.error) {
      return res.status(400).json({ success: false, message: requestNotesCheck.error });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Sample request must include at least one product item.',
      });
    }

    const parsedItems = [];
    const uniqueProductIds = new Set();

    for (let i = 0; i < items.length; i += 1) {
      const rawItem = items[i] || {};
      const productId = rawItem.productId ?? rawItem.product;
      const quantity = parsePositiveIntegerInput(rawItem.quantity);

      if (!productId || !mongoose.Types.ObjectId.isValid(String(productId))) {
        return res.status(400).json({
          success: false,
          message: `Invalid product ID at item index ${i}.`,
        });
      }
      const packSizeCheck = validateTextField(
        rawItem.packSize,
        `packSize at item index ${i}`,
        TEXT_LIMITS.PACK_SIZE,
        { required: true, emptyError: `packSize is required at item index ${i}.` }
      );
      if (packSizeCheck.error) {
        return res.status(400).json({
          success: false,
          message: packSizeCheck.error,
        });
      }
      if (quantity === null) {
        return res.status(400).json({
          success: false,
          message: `Item quantity at index ${i} must be an integer >= 1.`,
        });
      }
      const itemNotesCheck = validateTextField(
        rawItem.notes,
        `Item notes at index ${i}`,
        TEXT_LIMITS.ITEM_NOTES,
        { allowEmpty: true }
      );
      if (itemNotesCheck.error) {
        return res.status(400).json({
          success: false,
          message: itemNotesCheck.error,
        });
      }

      const idStr = String(productId);
      uniqueProductIds.add(idStr);
      parsedItems.push({
        productId: idStr,
        packSize: packSizeCheck.value,
        quantity,
        notes: itemNotesCheck.value ?? '',
      });
    }

    const products = await Product.find({ _id: { $in: Array.from(uniqueProductIds) } });
    const productMap = new Map(products.map((p) => [p._id.toString(), p]));

    for (const productId of uniqueProductIds) {
      const product = productMap.get(productId);
      if (!product) {
        return res.status(404).json({
          success: false,
          message: `Product not found for ID: ${productId}.`,
        });
      }
      if (product.isActive === false) {
        return res.status(400).json({
          success: false,
          message: `Product "${product.productName}" (${product.sku}) is inactive and cannot be sampled.`,
        });
      }
    }

    const sampleItems = parsedItems.map((item) => {
      const product = productMap.get(item.productId);
      return {
        product: product._id,
        productName: product.productName,
        sku: product.sku,
        packSize: item.packSize,
        quantity: item.quantity,
        notes: item.notes,
      };
    });

    const sampleRequest = await SampleRequest.create({
      sampleRequestNumber: generateSampleRequestNumber(),
      requestedBy: req.user._id,
      requestedByRole: req.user.role,
      customerName: nameCheck.value,
      customerEmail: normalizedEmail,
      customerPhone: phoneCheck.value,
      companyName: companyCheck.value ?? '',
      deliveryAddress: addressCheck.value,
      items: sampleItems,
      requestNotes: requestNotesCheck.value ?? '',
      adminNotes: '',
      status: SAMPLE_REQUEST_STATUSES.NEW,
      reviewedBy: null,
      reviewedAt: null,
    });

    void notifyAdminNewSampleRequest(sampleRequest).catch(() => {});

    return res.status(201).json({
      success: true,
      message: 'Sample request created successfully.',
      sampleRequest,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid sample request data.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to create sample request.',
    });
  }
}

/**
 * GET /api/sample-requests
 * Admin views all sample requests; Sales Executive views only their own requests.
 */
export async function getAllSampleRequests(req, res) {
  try {
    const pagination = parsePaginationParams(req.query);
    if (pagination.error) {
      return res.status(400).json({ success: false, message: pagination.error });
    }

    const { search, q, status } = req.query || {};
    const filter = {};

    if (req.user.role === USER_ROLES.SALES_EXECUTIVE) {
      filter.requestedBy = req.user._id;
    }

    if (status && String(status).trim() && String(status).trim().toUpperCase() !== 'ALL') {
      const normalizedStatus = normalizeSampleRequestStatus(status);
      if (!normalizedStatus) {
        return res.status(400).json({
          success: false,
          message:
            'Invalid status filter. Allowed values: NEW, UNDER_REVIEW, APPROVED, REJECTED, DISPATCHED, DELIVERED, CANCELLED.',
        });
      }
      filter.status = normalizedStatus;
    }

    const searchTerm = search || q;
    if (searchTerm && String(searchTerm).trim()) {
      const regex = new RegExp(escapeRegex(String(searchTerm).trim()), 'i');
      filter.$or = [
        { sampleRequestNumber: regex },
        { customerName: regex },
        { customerEmail: regex },
        { companyName: regex },
        { 'items.productName': regex },
        { 'items.sku': regex },
      ];
    }

    const [totalRecords, sampleRequests] = await Promise.all([
      SampleRequest.countDocuments(filter),
      SampleRequest.find(filter)
        .populate('requestedBy', 'name email username role')
        .populate('reviewedBy', 'name email username role')
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
    ]);

    return res.status(200).json({
      success: true,
      count: sampleRequests.length,
      pagination: buildPaginationMeta({
        totalRecords,
        page: pagination.page,
        limit: pagination.limit,
      }),
      sampleRequests,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve sample requests.',
    });
  }
}

/**
 * GET /api/sample-requests/:id
 * Admin can view any request; Sales Executive can view only their own requests.
 */
export async function getSampleRequestById(req, res) {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid sample request ID format.' });
    }

    const sampleRequest = await SampleRequest.findById(id)
      .populate('requestedBy', 'name email username role')
      .populate('reviewedBy', 'name email username role');

    if (!sampleRequest) {
      return res.status(404).json({ success: false, message: 'Sample request not found.' });
    }

    const ownerId = sampleRequest.requestedBy?._id
      ? sampleRequest.requestedBy._id.toString()
      : sampleRequest.requestedBy.toString();

    if (
      req.user.role === USER_ROLES.SALES_EXECUTIVE &&
      ownerId !== req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You can only view sample requests you created.',
      });
    }

    return res.status(200).json({
      success: true,
      sampleRequest,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve sample request.',
    });
  }
}

/**
 * PUT /api/sample-requests/:id
 * Admin-only: Update adminNotes and eligible customer/delivery details.
 */
export async function updateSampleRequest(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid sample request ID format.' });
    }

    const sampleRequest = await SampleRequest.findById(id);
    if (!sampleRequest) {
      return res.status(404).json({ success: false, message: 'Sample request not found.' });
    }

    if (
      sampleRequest.status === SAMPLE_REQUEST_STATUSES.REJECTED ||
      sampleRequest.status === SAMPLE_REQUEST_STATUSES.DELIVERED ||
      sampleRequest.status === SAMPLE_REQUEST_STATUSES.CANCELLED
    ) {
      return res.status(400).json({
        success: false,
        message: `Cannot modify a sample request with terminal status ${sampleRequest.status}.`,
      });
    }

    const {
      adminNotes,
      customerName,
      customerEmail,
      customerPhone,
      companyName,
      deliveryAddress,
      requestNotes,
    } = req.body || {};

    const hasDetailField =
      customerName !== undefined ||
      customerEmail !== undefined ||
      customerPhone !== undefined ||
      companyName !== undefined ||
      deliveryAddress !== undefined ||
      requestNotes !== undefined;

    if (adminNotes === undefined && !hasDetailField) {
      return res.status(400).json({
        success: false,
        message: 'Provide adminNotes or sample request details to update.',
      });
    }

    if (hasDetailField && sampleRequest.status === SAMPLE_REQUEST_STATUSES.DISPATCHED) {
      return res.status(400).json({
        success: false,
        message: 'Cannot modify customer or delivery details after a sample request is DISPATCHED.',
      });
    }

    if (customerName !== undefined) {
      const check = validateTextField(customerName, 'customerName', TEXT_LIMITS.CUSTOMER_NAME, {
        required: true,
        emptyError: 'customerName cannot be empty.',
      });
      if (check.error) {
        return res.status(400).json({ success: false, message: check.error });
      }
      sampleRequest.customerName = check.value;
    }

    if (customerEmail !== undefined) {
      const check = validateTextField(customerEmail, 'customerEmail', TEXT_LIMITS.EMAIL, {
        required: true,
        emptyError: 'Invalid customerEmail format.',
      });
      if (check.error) {
        return res.status(400).json({ success: false, message: check.error });
      }
      const normalizedEmail = check.value.toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
        return res.status(400).json({ success: false, message: 'Invalid customerEmail format.' });
      }
      sampleRequest.customerEmail = normalizedEmail;
    }

    if (customerPhone !== undefined) {
      const check = validateTextField(customerPhone, 'customerPhone', TEXT_LIMITS.PHONE, {
        required: true,
        emptyError: 'customerPhone cannot be empty.',
      });
      if (check.error) {
        return res.status(400).json({ success: false, message: check.error });
      }
      sampleRequest.customerPhone = check.value;
    }

    if (companyName !== undefined) {
      const check = validateTextField(companyName, 'companyName', TEXT_LIMITS.COMPANY_NAME, {
        allowEmpty: true,
      });
      if (check.error) {
        return res.status(400).json({ success: false, message: check.error });
      }
      sampleRequest.companyName = check.value;
    }

    if (deliveryAddress !== undefined) {
      const check = validateTextField(
        deliveryAddress,
        'deliveryAddress',
        TEXT_LIMITS.DELIVERY_ADDRESS,
        {
          required: true,
          emptyError: 'deliveryAddress cannot be empty.',
        }
      );
      if (check.error) {
        return res.status(400).json({ success: false, message: check.error });
      }
      sampleRequest.deliveryAddress = check.value;
    }

    if (requestNotes !== undefined) {
      const check = validateTextField(requestNotes, 'requestNotes', TEXT_LIMITS.NOTES, {
        allowEmpty: true,
      });
      if (check.error) {
        return res.status(400).json({ success: false, message: check.error });
      }
      sampleRequest.requestNotes = check.value;
    }

    if (adminNotes !== undefined) {
      const check = validateTextField(adminNotes, 'adminNotes', TEXT_LIMITS.NOTES, {
        allowEmpty: true,
      });
      if (check.error) {
        return res.status(400).json({ success: false, message: check.error });
      }
      sampleRequest.adminNotes = check.value;
    }

    sampleRequest.reviewedBy = req.user._id;
    sampleRequest.reviewedAt = new Date();

    await sampleRequest.save();

    return res.status(200).json({
      success: true,
      message: 'Sample request updated successfully.',
      sampleRequest,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid sample request update data.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to update sample request.',
    });
  }
}

/**
 * PATCH /api/sample-requests/:id/status
 * Admin-only: Transition sample request status with strict transition validation.
 */
export async function updateSampleRequestStatus(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid sample request ID format.' });
    }

    const { status, adminNotes } = req.body || {};
    if (!status || typeof status !== 'string' || !status.trim()) {
      return res.status(400).json({ success: false, message: 'status is required.' });
    }

    let sanitizedAdminNotes;
    if (adminNotes !== undefined) {
      const adminNotesCheck = validateTextField(adminNotes, 'adminNotes', TEXT_LIMITS.NOTES, {
        allowEmpty: true,
      });
      if (adminNotesCheck.error) {
        return res.status(400).json({ success: false, message: adminNotesCheck.error });
      }
      sanitizedAdminNotes = adminNotesCheck.value;
    }

    const targetStatus = normalizeSampleRequestStatus(status);
    if (!targetStatus) {
      return res.status(400).json({
        success: false,
        message:
          'Invalid status. Allowed values: NEW, UNDER_REVIEW, APPROVED, REJECTED, DISPATCHED, DELIVERED, CANCELLED.',
      });
    }

    const sampleRequest = await SampleRequest.findById(id);
    if (!sampleRequest) {
      return res.status(404).json({ success: false, message: 'Sample request not found.' });
    }

    if (targetStatus === sampleRequest.status) {
      return res.status(400).json({
        success: false,
        message: `Sample request is already in ${sampleRequest.status} status.`,
      });
    }

    const allowedNext = ALLOWED_SAMPLE_TRANSITIONS[sampleRequest.status] || [];
    if (!allowedNext.includes(targetStatus)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status transition from ${sampleRequest.status} to ${targetStatus}. Allowed next statuses: ${
          allowedNext.length ? allowedNext.join(', ') : 'none (terminal state)'
        }.`,
      });
    }

    if (sanitizedAdminNotes !== undefined) {
      sampleRequest.adminNotes = sanitizedAdminNotes;
    }

    sampleRequest.status = targetStatus;
    sampleRequest.reviewedBy = req.user._id;
    sampleRequest.reviewedAt = new Date();

    await sampleRequest.save();

    void notifySalesExecutiveSampleStatus(sampleRequest).catch(() => {});

    return res.status(200).json({
      success: true,
      message: `Sample request status updated to ${sampleRequest.status}.`,
      sampleRequest,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid sample request status data.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to update sample request status.',
    });
  }
}

/**
 * PATCH /api/sample-requests/:id/cancel
 * Sales Executive (own request) or Admin: Cancel eligible request (only while NEW or UNDER_REVIEW).
 */
export async function cancelSampleRequest(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid sample request ID format.' });
    }

    const sampleRequest = await SampleRequest.findById(id);
    if (!sampleRequest) {
      return res.status(404).json({ success: false, message: 'Sample request not found.' });
    }

    if (
      req.user.role === USER_ROLES.SALES_EXECUTIVE &&
      sampleRequest.requestedBy.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You can only cancel sample requests you created.',
      });
    }

    if (
      sampleRequest.status !== SAMPLE_REQUEST_STATUSES.NEW &&
      sampleRequest.status !== SAMPLE_REQUEST_STATUSES.UNDER_REVIEW
    ) {
      return res.status(400).json({
        success: false,
        message: `Cannot cancel a sample request with status ${sampleRequest.status}. Cancellation is only allowed while NEW or UNDER_REVIEW.`,
      });
    }

    sampleRequest.status = SAMPLE_REQUEST_STATUSES.CANCELLED;
    if (req.user.role === USER_ROLES.ADMIN) {
      sampleRequest.reviewedBy = req.user._id;
      sampleRequest.reviewedAt = new Date();
    }

    await sampleRequest.save();

    return res.status(200).json({
      success: true,
      message: 'Sample request cancelled successfully.',
      sampleRequest,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to cancel sample request.',
    });
  }
}
