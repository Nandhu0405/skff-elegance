import crypto from 'crypto';
import mongoose from 'mongoose';
import Quotation, {
  QUOTATION_STATUSES,
  ALLOWED_QUOTATION_TRANSITIONS,
  normalizeQuotationStatus,
} from '../models/Quotation.js';
import Product from '../models/Product.js';
import { USER_ROLES } from '../models/User.js';
import {
  notifyAdminNewQuotation,
  notifySalesExecutiveQuotationStatus,
} from '../services/emailService.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function generateQuotationNumber() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `RFQ-${datePart}-${randomPart}`;
}

function isPositiveInteger(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function isNonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function applyAdminItemPricing(quotation, pricingItems) {
  if (!Array.isArray(pricingItems) || pricingItems.length === 0) {
    const err = new Error('items pricing must be a non-empty array when providing quotes.');
    err.statusCode = 400;
    throw err;
  }

  for (const entry of pricingItems) {
    if (!entry || typeof entry !== 'object') {
      const err = new Error('Each item pricing entry must be an object.');
      err.statusCode = 400;
      throw err;
    }

    const unitPrice = Number(entry.unitPrice);
    if (!isNonNegativeNumber(unitPrice)) {
      const err = new Error('Each quoted item unitPrice must be a non-negative number.');
      err.statusCode = 400;
      throw err;
    }

    const targetProductId = entry.productId ?? entry.product;
    const targetSku = entry.sku ? String(entry.sku).trim().toUpperCase() : null;

    let matched = false;
    for (const qItem of quotation.items) {
      const idMatches = targetProductId && qItem.product.toString() === String(targetProductId);
      const skuMatches = targetSku && qItem.sku === targetSku;

      if (idMatches || skuMatches) {
        qItem.unitPrice = Number(unitPrice.toFixed(2));
        qItem.lineTotal = Number((qItem.unitPrice * qItem.quantity).toFixed(2));
        matched = true;
      }
    }

    if (!matched) {
      const err = new Error('Quoted item does not match any product in this quotation.');
      err.statusCode = 400;
      throw err;
    }
  }

  const allItemsPriced = quotation.items.every(
    (item) => typeof item.unitPrice === 'number' && typeof item.lineTotal === 'number'
  );

  if (allItemsPriced) {
    const sum = quotation.items.reduce((acc, item) => acc + item.lineTotal, 0);
    quotation.subtotal = Number(sum.toFixed(2));
    quotation.totalAmount = quotation.subtotal;
  }
}

/**
 * POST /api/quotations
 * Admin & Sales Executive: Create a new quotation request (status starts as NEW).
 */
export async function createQuotation(req, res) {
  try {
    const body = req.body || {};
    const customerName = body.customerName;
    const customerEmail = body.customerEmail ?? body.email;
    const customerPhone = body.customerPhone ?? body.phone;
    const companyName = body.companyName ?? '';
    const deliveryAddress = body.deliveryAddress ?? body.shippingAddress;
    const items = body.items;
    const notes = body.notes ?? body.message ?? '';

    if (!customerName || !String(customerName).trim()) {
      return res.status(400).json({ success: false, message: 'customerName is required.' });
    }
    if (!customerEmail || !String(customerEmail).trim()) {
      return res.status(400).json({ success: false, message: 'customerEmail is required.' });
    }
    const normalizedEmail = String(customerEmail).trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid customerEmail.' });
    }
    if (!customerPhone || !String(customerPhone).trim()) {
      return res.status(400).json({ success: false, message: 'customerPhone is required.' });
    }
    if (!deliveryAddress || !String(deliveryAddress).trim()) {
      return res.status(400).json({ success: false, message: 'deliveryAddress is required.' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Quotation must include at least one item.' });
    }

    const parsedItems = [];
    const uniqueProductIds = new Set();

    for (let i = 0; i < items.length; i += 1) {
      const rawItem = items[i] || {};
      const productId = rawItem.productId ?? rawItem.product;
      const quantity = Number(rawItem.quantity);

      if (!productId || !mongoose.Types.ObjectId.isValid(String(productId))) {
        return res.status(400).json({
          success: false,
          message: `Invalid product ID at item index ${i}.`,
        });
      }
      if (!isPositiveInteger(quantity)) {
        return res.status(400).json({
          success: false,
          message: `Item quantity at index ${i} must be an integer >= 1.`,
        });
      }

      const idStr = String(productId);
      uniqueProductIds.add(idStr);
      parsedItems.push({
        productId: idStr,
        quantity,
        packSize: rawItem.packSize ? String(rawItem.packSize).trim() : '',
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
          message: `Product "${product.productName}" (${product.sku}) is inactive and cannot be quoted.`,
        });
      }
    }

    const quotationItems = parsedItems.map((item) => {
      const product = productMap.get(item.productId);
      return {
        product: product._id,
        productName: product.productName,
        sku: product.sku,
        quantity: item.quantity,
        packSize: item.packSize,
        unitPrice: null,
        lineTotal: null,
      };
    });

    const quotation = await Quotation.create({
      quotationNumber: generateQuotationNumber(),
      requestedBy: req.user._id,
      requestedByRole: req.user.role,
      customerName: String(customerName).trim(),
      customerEmail: normalizedEmail,
      customerPhone: String(customerPhone).trim(),
      companyName: companyName ? String(companyName).trim() : '',
      deliveryAddress: String(deliveryAddress).trim(),
      items: quotationItems,
      subtotal: null,
      totalAmount: null,
      notes: notes ? String(notes).trim() : '',
      adminNotes: '',
      status: QUOTATION_STATUSES.NEW,
      reviewedBy: null,
      quotedAt: null,
    });

    void notifyAdminNewQuotation(quotation).catch(() => {});

    return res.status(201).json({
      success: true,
      message: 'Quotation request created successfully.',
      quotation,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid quotation data.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to create quotation request.',
    });
  }
}

/**
 * GET /api/quotations
 * Admin views all quotations; Sales Executive views only quotations they requested.
 */
export async function getAllQuotations(req, res) {
  try {
    const { search, q, status } = req.query || {};
    const filter = {};

    if (req.user.role === USER_ROLES.SALES_EXECUTIVE) {
      filter.requestedBy = req.user._id;
    }

    if (status && String(status).trim() && String(status).trim().toUpperCase() !== 'ALL') {
      const normalizedStatus = normalizeQuotationStatus(status);
      if (!normalizedStatus) {
        return res.status(400).json({
          success: false,
          message: 'Invalid status filter. Allowed values: NEW, UNDER_REVIEW, QUOTED, ACCEPTED, REJECTED.',
        });
      }
      filter.status = normalizedStatus;
    }

    const searchTerm = search || q;
    if (searchTerm && String(searchTerm).trim()) {
      const regex = new RegExp(escapeRegex(String(searchTerm).trim()), 'i');
      filter.$or = [
        { quotationNumber: regex },
        { customerName: regex },
        { customerEmail: regex },
        { companyName: regex },
        { 'items.productName': regex },
        { 'items.sku': regex },
      ];
    }

    const quotations = await Quotation.find(filter)
      .populate('requestedBy', 'name email username role')
      .populate('reviewedBy', 'name email username role')
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: quotations.length,
      quotations,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve quotations.',
    });
  }
}

/**
 * GET /api/quotations/:id
 * Admin can view any quotation; Sales Executive can view only quotations they requested.
 */
export async function getQuotationById(req, res) {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid quotation ID format.' });
    }

    const quotation = await Quotation.findById(id)
      .populate('requestedBy', 'name email username role')
      .populate('reviewedBy', 'name email username role');

    if (!quotation) {
      return res.status(404).json({ success: false, message: 'Quotation not found.' });
    }

    const ownerId = quotation.requestedBy?._id
      ? quotation.requestedBy._id.toString()
      : quotation.requestedBy.toString();

    if (
      req.user.role === USER_ROLES.SALES_EXECUTIVE &&
      ownerId !== req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You can only view quotations you requested.',
      });
    }

    return res.status(200).json({
      success: true,
      quotation,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve quotation.',
    });
  }
}

/**
 * PUT /api/quotations/:id
 * Admin-only: Provide item pricing, adminNotes, and/or update quotation status.
 */
export async function updateQuotation(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid quotation ID format.' });
    }

    const quotation = await Quotation.findById(id);
    if (!quotation) {
      return res.status(404).json({ success: false, message: 'Quotation not found.' });
    }

    if (
      quotation.status === QUOTATION_STATUSES.ACCEPTED ||
      quotation.status === QUOTATION_STATUSES.REJECTED
    ) {
      return res.status(400).json({
        success: false,
        message: `Cannot modify a quotation with terminal status ${quotation.status}.`,
      });
    }

    const { items, adminNotes, status } = req.body || {};
    const hasPricing = items !== undefined;
    const hasAdminNotes = adminNotes !== undefined;
    const hasStatus = status !== undefined;

    if (!hasPricing && !hasAdminNotes && !hasStatus) {
      return res.status(400).json({
        success: false,
        message: 'Provide items pricing, adminNotes, or status to update.',
      });
    }

    if (hasPricing) {
      applyAdminItemPricing(quotation, items);
      quotation.reviewedBy = req.user._id;
      quotation.quotedAt = new Date();
    }

    if (hasAdminNotes) {
      quotation.adminNotes = adminNotes ? String(adminNotes).trim() : '';
      quotation.reviewedBy = req.user._id;
    }

    const previousStatus = quotation.status;
    if (hasStatus) {
      const targetStatus = normalizeQuotationStatus(status);
      if (!targetStatus) {
        return res.status(400).json({
          success: false,
          message: 'Invalid status. Allowed values: NEW, UNDER_REVIEW, QUOTED, ACCEPTED, REJECTED.',
        });
      }

      const previousStatus = quotation.status;
    if (targetStatus !== quotation.status) {
        const allowedNext = ALLOWED_QUOTATION_TRANSITIONS[quotation.status] || [];
        if (!allowedNext.includes(targetStatus)) {
          return res.status(400).json({
            success: false,
            message: `Invalid status transition from ${quotation.status} to ${targetStatus}. Allowed next statuses: ${
              allowedNext.length ? allowedNext.join(', ') : 'none (terminal state)'
            }.`,
          });
        }

        if (targetStatus === QUOTATION_STATUSES.QUOTED) {
          const allPriced = quotation.items.every(
            (item) => typeof item.unitPrice === 'number' && item.unitPrice >= 0
          );
          if (!allPriced) {
            return res.status(400).json({
              success: false,
              message: 'All quotation items must have a valid unitPrice before marking as QUOTED.',
            });
          }
          quotation.quotedAt = quotation.quotedAt || new Date();
        }

        quotation.status = targetStatus;
        quotation.reviewedBy = req.user._id;
      }
    }

    await quotation.save();

    if (quotation.status !== previousStatus) {
      void notifySalesExecutiveQuotationStatus(quotation).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: 'Quotation updated successfully.',
      quotation,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid quotation update data.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to update quotation.',
    });
  }
}

/**
 * PATCH /api/quotations/:id/status
 * Admin: transition quotation status and optionally supply adminNotes or items pricing.
 * Sales Executive: transition own QUOTED quotation to ACCEPTED or REJECTED only.
 */
export async function updateQuotationStatus(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid quotation ID format.' });
    }

    const body = req.body || {};
    const { status, adminNotes, items } = body;
    if (!status || !String(status).trim()) {
      return res.status(400).json({ success: false, message: 'status is required.' });
    }

    const targetStatus = normalizeQuotationStatus(status);
    if (!targetStatus) {
      return res.status(400).json({
        success: false,
        message: 'Invalid status. Allowed values: NEW, UNDER_REVIEW, QUOTED, ACCEPTED, REJECTED.',
      });
    }

    const quotation = await Quotation.findById(id);
    if (!quotation) {
      return res.status(404).json({ success: false, message: 'Quotation not found.' });
    }

    const isAdmin = req.user.role === USER_ROLES.ADMIN;
    const isSalesExec = req.user.role === USER_ROLES.SALES_EXECUTIVE;

    if (!isAdmin && !isSalesExec) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You do not have permission to update quotation status.',
      });
    }

    if (isSalesExec) {
      const ownerId = quotation.requestedBy?._id
        ? quotation.requestedBy._id.toString()
        : quotation.requestedBy.toString();

      if (ownerId !== req.user._id.toString()) {
        return res.status(403).json({
          success: false,
          message: 'Access denied. You can only update status for quotations you requested.',
        });
      }

      const restrictedFields = [
        'items',
        'unitPrice',
        'lineTotal',
        'subtotal',
        'totalAmount',
        'reviewedBy',
        'quotedAt',
        'adminNotes',
      ];
      const attemptedRestricted = restrictedFields.filter((field) => body[field] !== undefined);
      if (attemptedRestricted.length > 0) {
        return res.status(403).json({
          success: false,
          message: `Access denied. Sales Executives cannot modify restricted fields: ${attemptedRestricted.join(', ')}.`,
        });
      }

      if (
        targetStatus !== QUOTATION_STATUSES.ACCEPTED &&
        targetStatus !== QUOTATION_STATUSES.REJECTED
      ) {
        return res.status(403).json({
          success: false,
          message: 'Access denied. Sales Executives can only change a QUOTED quotation to ACCEPTED or REJECTED.',
        });
      }
    }

    if (isAdmin) {
      if (items !== undefined) {
        applyAdminItemPricing(quotation, items);
        quotation.quotedAt = new Date();
      }

      if (adminNotes !== undefined) {
        quotation.adminNotes = adminNotes ? String(adminNotes).trim() : '';
      }
    }

    const previousStatus = quotation.status;
    if (targetStatus !== quotation.status) {
      const allowedNext = ALLOWED_QUOTATION_TRANSITIONS[quotation.status] || [];
      if (!allowedNext.includes(targetStatus)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status transition from ${quotation.status} to ${targetStatus}. Allowed next statuses: ${
            allowedNext.length ? allowedNext.join(', ') : 'none (terminal state)'
          }.`,
        });
      }

      if (targetStatus === QUOTATION_STATUSES.QUOTED) {
        const allPriced = quotation.items.every(
          (item) => typeof item.unitPrice === 'number' && item.unitPrice >= 0
        );
        if (!allPriced) {
          return res.status(400).json({
            success: false,
            message: 'All quotation items must have a valid unitPrice before marking as QUOTED.',
          });
        }
        quotation.quotedAt = quotation.quotedAt || new Date();
      }

      quotation.status = targetStatus;
    }

    if (isAdmin) {
      quotation.reviewedBy = req.user._id;
    }

    await quotation.save();

    if (quotation.status !== previousStatus) {
      void notifySalesExecutiveQuotationStatus(quotation).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: `Quotation status updated to ${quotation.status}.`,
      quotation,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to update quotation status.',
    });
  }
}
