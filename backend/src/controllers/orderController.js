import crypto from 'crypto';
import mongoose from 'mongoose';
import Order, {
  ORDER_STATUSES,
  ALLOWED_STATUS_TRANSITIONS,
  normalizeOrderStatus,
} from '../models/Order.js';
import Product, { AVAILABILITY_STATUSES } from '../models/Product.js';
import { USER_ROLES } from '../models/User.js';
import {
  notifyAdminNewOrder,
  notifyCustomerOrderStatus,
} from '../services/emailService.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function generateOrderNumber() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ORD-${datePart}-${randomPart}`;
}

function isPositiveInteger(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function isNonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isTransactionUnsupportedError(error) {
  if (!error) return false;
  const msg = String(error.message || '');
  return (
    error.code === 20 ||
    error.code === 263 ||
    msg.includes('Transaction numbers are only allowed on a replica set') ||
    msg.includes('does not support transactions') ||
    msg.includes('sessions are not supported')
  );
}

/**
 * Executes work inside a MongoDB transaction when supported (e.g. Atlas replica set).
 * Falls back to non-transactional execution on standalone MongoDB instances.
 */
async function runWithOptionalTransaction(work) {
  let session = null;
  try {
    session = await mongoose.startSession();
    return await session.withTransaction(async () => work(session, true));
  } catch (error) {
    if (isTransactionUnsupportedError(error)) {
      return await work(null, false);
    }
    throw error;
  } finally {
    if (session) {
      await session.endSession();
    }
  }
}

function aggregateItemQuantities(items) {
  const map = new Map();
  for (const item of items) {
    const key = item.product.toString();
    map.set(key, (map.get(key) || 0) + item.quantity);
  }
  return Array.from(map.entries()).map(([productId, quantity]) => ({ productId, quantity }));
}

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeTrackingUpdates(rawTracking) {
  if (!rawTracking || typeof rawTracking !== 'object' || Array.isArray(rawTracking)) {
    const err = new Error('tracking must be an object.');
    err.statusCode = 400;
    throw err;
  }

  const updates = {};

  if (rawTracking.carrier !== undefined) {
    if (typeof rawTracking.carrier !== 'string') {
      const err = new Error('tracking.carrier must be a string.');
      err.statusCode = 400;
      throw err;
    }
    updates.carrier = rawTracking.carrier.trim();
  }

  if (rawTracking.trackingNumber !== undefined) {
    if (typeof rawTracking.trackingNumber !== 'string') {
      const err = new Error('tracking.trackingNumber must be a string.');
      err.statusCode = 400;
      throw err;
    }
    updates.trackingNumber = rawTracking.trackingNumber.trim();
  }

  if (rawTracking.trackingUrl !== undefined) {
    if (typeof rawTracking.trackingUrl !== 'string') {
      const err = new Error('tracking.trackingUrl must be a string.');
      err.statusCode = 400;
      throw err;
    }
    const trimmedUrl = rawTracking.trackingUrl.trim();
    if (trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
      const err = new Error('tracking.trackingUrl must be a valid http or https URL.');
      err.statusCode = 400;
      throw err;
    }
    updates.trackingUrl = trimmedUrl;
  }

  if (rawTracking.estimatedDeliveryDate !== undefined) {
    if (rawTracking.estimatedDeliveryDate === null || rawTracking.estimatedDeliveryDate === '') {
      updates.estimatedDeliveryDate = null;
    } else {
      const parsedDate = new Date(rawTracking.estimatedDeliveryDate);
      if (Number.isNaN(parsedDate.getTime())) {
        const err = new Error('tracking.estimatedDeliveryDate must be a valid date.');
        err.statusCode = 400;
        throw err;
      }
      updates.estimatedDeliveryDate = parsedDate;
    }
  }

  return updates;
}

function buildStatusHistoryEntry(status, actor, note = '') {
  return {
    status,
    note: note ? String(note).trim() : '',
    changedBy: actor?._id,
    changedByRole: actor?.role || USER_ROLES.ADMIN,
    changedAt: new Date(),
  };
}

function applyTrackingAndHistory(order, targetStatus, { actor, statusNote, trackingUpdates, isStatusChange }) {
  if (!order.tracking) {
    order.tracking = {};
  }

  if (trackingUpdates && Object.keys(trackingUpdates).length > 0) {
    Object.assign(order.tracking, trackingUpdates);
  }

  if (isStatusChange) {
    if (targetStatus === ORDER_STATUSES.SHIPPED && !order.tracking.shippedAt) {
      order.tracking.shippedAt = new Date();
    }
    if (targetStatus === ORDER_STATUSES.DELIVERED && !order.tracking.deliveredAt) {
      order.tracking.deliveredAt = new Date();
    }

    if (!Array.isArray(order.statusHistory)) {
      order.statusHistory = [];
    }
    if (actor?._id) {
      order.statusHistory.push(buildStatusHistoryEntry(targetStatus, actor, statusNote));
    }
  }
}

async function applyTransitionWithInventory(order, targetStatus, detailUpdates = null, options = {}) {
  const { actor = null, statusNote = '', trackingUpdates = null } = options;

  if (targetStatus === order.status) {
    if (detailUpdates) {
      Object.assign(order, detailUpdates);
    }
    applyTrackingAndHistory(order, targetStatus, {
      actor,
      statusNote,
      trackingUpdates,
      isStatusChange: false,
    });
    if (detailUpdates || (trackingUpdates && Object.keys(trackingUpdates).length > 0)) {
      await order.save();
    }
    return order;
  }

  const allowedNext = ALLOWED_STATUS_TRANSITIONS[order.status] || [];
  if (!allowedNext.includes(targetStatus)) {
    const err = new Error(
      `Invalid status transition from ${order.status} to ${targetStatus}. Allowed next statuses: ${
        allowedNext.length ? allowedNext.join(', ') : 'none (terminal state)'
      }.`
    );
    err.statusCode = 400;
    throw err;
  }

  const shouldDeduct = targetStatus === ORDER_STATUSES.CONFIRMED && !order.stockDeducted;
  const shouldRestore =
    targetStatus === ORDER_STATUSES.CANCELLED && order.stockDeducted && !order.stockRestored;

  if (!shouldDeduct && !shouldRestore) {
    if (detailUpdates) Object.assign(order, detailUpdates);
    order.status = targetStatus;
    if (targetStatus === ORDER_STATUSES.CANCELLED) {
      order.cancelledAt = new Date();
    }
    applyTrackingAndHistory(order, targetStatus, {
      actor,
      statusNote,
      trackingUpdates,
      isStatusChange: true,
    });
    await order.save();
    return order;
  }

  const aggregated = aggregateItemQuantities(order.items);

  return runWithOptionalTransaction(async (session, inTransaction) => {
    const deductedInFallback = [];

    try {
      if (shouldDeduct) {
        for (const { productId, quantity } of aggregated) {
          const updatedProduct = await Product.findOneAndUpdate(
            {
              _id: productId,
              availabilityStatus: { $ne: AVAILABILITY_STATUSES.OUT_OF_STOCK },
              stockQuantity: { $gte: quantity },
            },
            { $inc: { stockQuantity: -quantity } },
            session ? { new: true, session } : { new: true }
          );

          if (!updatedProduct) {
            const product = await Product.findById(productId, null, session ? { session } : undefined);
            if (!product) {
              const err = new Error(`Product (${productId}) no longer exists.`);
              err.statusCode = 404;
              throw err;
            }
            if (product.availabilityStatus === AVAILABILITY_STATUSES.OUT_OF_STOCK) {
              const err = new Error(`Product "${product.productName}" (${product.sku}) is OUT_OF_STOCK.`);
              err.statusCode = 400;
              throw err;
            }
            const err = new Error(
              `Insufficient stock for "${product.productName}" (${product.sku}). Available: ${product.stockQuantity ?? 0}, Required: ${quantity}.`
            );
            err.statusCode = 409;
            throw err;
          }

          if (!inTransaction) {
            deductedInFallback.push({ productId, quantity });
          }
        }

        order.stockDeducted = true;
        order.confirmedAt = new Date();
      } else if (shouldRestore) {
        for (const { productId, quantity } of aggregated) {
          await Product.findByIdAndUpdate(
            productId,
            { $inc: { stockQuantity: quantity } },
            session ? { session } : undefined
          );
        }

        order.stockRestored = true;
        order.cancelledAt = new Date();
      }

      if (detailUpdates) Object.assign(order, detailUpdates);
      order.status = targetStatus;
      applyTrackingAndHistory(order, targetStatus, {
        actor,
        statusNote,
        trackingUpdates,
        isStatusChange: true,
      });

      await order.save(session ? { session } : undefined);
      return order;
    } catch (error) {
      if (!inTransaction && deductedInFallback.length > 0) {
        for (const entry of deductedInFallback) {
          await Product.findByIdAndUpdate(entry.productId, { $inc: { stockQuantity: entry.quantity } });
        }
      }
      throw error;
    }
  });
}

/**
 * POST /api/orders
 * Admin & Sales Executive: Create a new order (status starts as PENDING; totals computed server-side).
 */
export async function createOrder(req, res) {
  try {
    const body = req.body || {};
    const customerName = body.customerName;
    const customerEmail = body.customerEmail ?? body.email;
    const customerPhone = body.customerPhone ?? body.phone;
    const deliveryAddress = body.deliveryAddress ?? body.shippingAddress;
    const items = body.items;
    const notes = body.notes ?? body.clientNotes ?? '';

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
      return res.status(400).json({ success: false, message: 'Order must include at least one item.' });
    }

    const requestedByProduct = new Map();
    const parsedItems = [];

    for (let i = 0; i < items.length; i += 1) {
      const rawItem = items[i] || {};
      const productId = rawItem.productId ?? rawItem.product;
      const quantity = Number(rawItem.quantity);
      const unitPrice = Number(rawItem.unitPrice ?? rawItem.price);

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
      if (!isNonNegativeNumber(unitPrice)) {
        return res.status(400).json({
          success: false,
          message: `Item unitPrice at index ${i} must be a non-negative number.`,
        });
      }

      const idStr = String(productId);
      requestedByProduct.set(idStr, (requestedByProduct.get(idStr) || 0) + quantity);
      parsedItems.push({
        productId: idStr,
        packSize: rawItem.packSize ? String(rawItem.packSize).trim() : '',
        quantity,
        unitPrice: Number(unitPrice.toFixed(2)),
      });
    }

    const productIds = Array.from(requestedByProduct.keys());
    const products = await Product.find({ _id: { $in: productIds } });
    const productMap = new Map(products.map((p) => [p._id.toString(), p]));

    for (const [productId, totalQty] of requestedByProduct.entries()) {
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
          message: `Product "${product.productName}" (${product.sku}) is inactive and cannot be ordered.`,
        });
      }
      if (product.availabilityStatus === AVAILABILITY_STATUSES.OUT_OF_STOCK) {
        return res.status(400).json({
          success: false,
          message: `Product "${product.productName}" (${product.sku}) is OUT_OF_STOCK.`,
        });
      }
      if (
        product.availabilityStatus === AVAILABILITY_STATUSES.IN_STOCK &&
        (product.stockQuantity ?? 0) < totalQty
      ) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for "${product.productName}" (${product.sku}). Available: ${product.stockQuantity ?? 0}, Requested: ${totalQty}.`,
        });
      }
    }

    let subtotal = 0;
    const orderItems = parsedItems.map((item) => {
      const product = productMap.get(item.productId);
      const lineTotal = Number((item.unitPrice * item.quantity).toFixed(2));
      subtotal += lineTotal;
      return {
        product: product._id,
        productName: product.productName,
        sku: product.sku,
        packSize: item.packSize,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal,
      };
    });

    subtotal = Number(subtotal.toFixed(2));
    const totalAmount = subtotal;

    const order = await Order.create({
      orderNumber: generateOrderNumber(),
      customerName: String(customerName).trim(),
      customerEmail: normalizedEmail,
      customerPhone: String(customerPhone).trim(),
      deliveryAddress: String(deliveryAddress).trim(),
      items: orderItems,
      subtotal,
      totalAmount,
      status: ORDER_STATUSES.PENDING,
      stockDeducted: false,
      stockRestored: false,
      notes: notes ? String(notes).trim() : '',
      createdBy: req.user._id,
      createdByRole: req.user.role,
      statusHistory: [buildStatusHistoryEntry(ORDER_STATUSES.PENDING, req.user, 'Order created.')],
      tracking: {},
    });

    void notifyAdminNewOrder(order).catch(() => {});

    return res.status(201).json({
      success: true,
      message: 'Order created successfully.',
      order,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid order data.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to create order.',
    });
  }
}

/**
 * GET /api/orders
 * Admin views all orders; Sales Executive views only orders they created.
 */
export async function getAllOrders(req, res) {
  try {
    const { search, q, status } = req.query || {};
    const filter = {};

    if (req.user.role === USER_ROLES.SALES_EXECUTIVE) {
      filter.createdBy = req.user._id;
    }

    if (status && String(status).trim() && String(status).trim().toUpperCase() !== 'ALL') {
      const normalizedStatus = normalizeOrderStatus(status);
      if (!normalizedStatus) {
        return res.status(400).json({
          success: false,
          message:
            'Invalid status filter. Allowed values: PENDING, CONFIRMED, PROCESSING, SHIPPED, DELIVERED, CANCELLED.',
        });
      }
      filter.status = normalizedStatus;
    }

    const searchTerm = search || q;
    if (searchTerm && String(searchTerm).trim()) {
      const regex = new RegExp(escapeRegex(String(searchTerm).trim()), 'i');
      filter.$or = [
        { orderNumber: regex },
        { customerName: regex },
        { customerEmail: regex },
        { customerPhone: regex },
        { 'items.productName': regex },
        { 'items.sku': regex },
      ];
    }

    const orders = await Order.find(filter)
      .populate('createdBy', 'name email username role')
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: orders.length,
      orders,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve orders.',
    });
  }
}

/**
 * GET /api/orders/:id
 * Admin can view any order; Sales Executive can view only orders they created.
 */
export async function getOrderById(req, res) {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const order = await Order.findById(id).populate('createdBy', 'name email username role');
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    const ownerId = order.createdBy?._id ? order.createdBy._id.toString() : order.createdBy.toString();
    if (
      req.user.role === USER_ROLES.SALES_EXECUTIVE &&
      ownerId !== req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You can only view orders you created.',
      });
    }

    return res.status(200).json({
      success: true,
      order,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve order.',
    });
  }
}

/**
 * PUT /api/orders/:id
 * Admin-only: Update customer/delivery details (when not terminal) and/or order status.
 */
export async function updateOrder(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    const body = req.body || {};
    if (body.statusHistory !== undefined) {
      return res.status(400).json({
        success: false,
        message: 'statusHistory is managed automatically and cannot be modified directly.',
      });
    }

    const {
      customerName,
      customerEmail,
      customerPhone,
      deliveryAddress,
      notes,
      status,
      statusNote,
    } = body;

    const detailUpdates = {};
    const hasDetailUpdate =
      customerName !== undefined ||
      customerEmail !== undefined ||
      customerPhone !== undefined ||
      deliveryAddress !== undefined ||
      notes !== undefined;

    if (
      hasDetailUpdate &&
      (order.status === ORDER_STATUSES.DELIVERED || order.status === ORDER_STATUSES.CANCELLED)
    ) {
      return res.status(400).json({
        success: false,
        message: `Cannot modify details of an order with status ${order.status}.`,
      });
    }

    if (customerName !== undefined) {
      if (!String(customerName).trim()) {
        return res.status(400).json({ success: false, message: 'customerName cannot be empty.' });
      }
      detailUpdates.customerName = String(customerName).trim();
    }

    if (customerEmail !== undefined) {
      const normalizedEmail = String(customerEmail).trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
        return res.status(400).json({ success: false, message: 'Invalid customerEmail format.' });
      }
      detailUpdates.customerEmail = normalizedEmail;
    }

    if (customerPhone !== undefined) {
      if (!String(customerPhone).trim()) {
        return res.status(400).json({ success: false, message: 'customerPhone cannot be empty.' });
      }
      detailUpdates.customerPhone = String(customerPhone).trim();
    }

    if (deliveryAddress !== undefined) {
      if (!String(deliveryAddress).trim()) {
        return res.status(400).json({ success: false, message: 'deliveryAddress cannot be empty.' });
      }
      detailUpdates.deliveryAddress = String(deliveryAddress).trim();
    }

    if (notes !== undefined) {
      detailUpdates.notes = notes ? String(notes).trim() : '';
    }

    let targetStatus = order.status;
    if (status !== undefined) {
      const normalizedStatus = normalizeOrderStatus(status);
      if (!normalizedStatus) {
        return res.status(400).json({
          success: false,
          message:
            'Invalid status. Allowed values: PENDING, CONFIRMED, PROCESSING, SHIPPED, DELIVERED, CANCELLED.',
        });
      }
      targetStatus = normalizedStatus;
    }

    if (!hasDetailUpdate && status === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Provide at least one field to update.',
      });
    }

    const previousStatus = order.status;
    const updatedOrder = await applyTransitionWithInventory(
      order,
      targetStatus,
      hasDetailUpdate ? detailUpdates : null,
      {
        actor: req.user,
        statusNote: statusNote ? String(statusNote).trim() : '',
      }
    );

    if (
      targetStatus !== previousStatus &&
      (targetStatus === ORDER_STATUSES.CONFIRMED ||
        targetStatus === ORDER_STATUSES.SHIPPED ||
        targetStatus === ORDER_STATUSES.DELIVERED)
    ) {
      void notifyCustomerOrderStatus(updatedOrder).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: 'Order updated successfully.',
      order: updatedOrder,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid order update data.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to update order.',
    });
  }
}

/**
 * PATCH /api/orders/:id/status
 * Admin-only: Update order status with transition, statusHistory & inventory integration.
 */
export async function updateOrderStatus(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const body = req.body || {};
    if (body.statusHistory !== undefined) {
      return res.status(400).json({
        success: false,
        message: 'statusHistory is managed automatically and cannot be modified directly.',
      });
    }

    const { status, statusNote, tracking } = body;
    if (!status || !String(status).trim()) {
      return res.status(400).json({ success: false, message: 'status is required.' });
    }

    const targetStatus = normalizeOrderStatus(status);
    if (!targetStatus) {
      return res.status(400).json({
        success: false,
        message:
          'Invalid status. Allowed values: PENDING, CONFIRMED, PROCESSING, SHIPPED, DELIVERED, CANCELLED.',
      });
    }

    const trackingUpdates = tracking !== undefined ? sanitizeTrackingUpdates(tracking) : null;

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    const updatedOrder = await applyTransitionWithInventory(order, targetStatus, null, {
      actor: req.user,
      statusNote: statusNote ? String(statusNote).trim() : '',
      trackingUpdates,
    });

    if (
      targetStatus === ORDER_STATUSES.CONFIRMED ||
      targetStatus === ORDER_STATUSES.SHIPPED ||
      targetStatus === ORDER_STATUSES.DELIVERED
    ) {
      void notifyCustomerOrderStatus(updatedOrder).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: `Order status updated to ${updatedOrder.status}.`,
      order: updatedOrder,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to update order status.',
    });
  }
}

/**
 * GET /api/orders/:id/tracking
 * Admin can view tracking for any order; Sales Executive can view tracking only for orders they created.
 */
export async function getOrderTracking(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const order = await Order.findById(id)
      .populate('createdBy', 'name email username role')
      .populate('statusHistory.changedBy', 'name email username role');

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    const ownerId = order.createdBy?._id ? order.createdBy._id.toString() : order.createdBy.toString();
    if (
      req.user.role === USER_ROLES.SALES_EXECUTIVE &&
      ownerId !== req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You can only view tracking details for orders you created.',
      });
    }

    return res.status(200).json({
      success: true,
      orderId: order._id,
      orderNumber: order.orderNumber,
      status: order.status,
      confirmedAt: order.confirmedAt,
      cancelledAt: order.cancelledAt,
      tracking: order.tracking || {},
      statusHistory: order.statusHistory || [],
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve order tracking details.',
    });
  }
}

/**
 * PATCH /api/orders/:id/tracking
 * Admin-only: Update shipment/courier tracking details for an order.
 */
export async function updateOrderTracking(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const body = req.body || {};
    if (body.statusHistory !== undefined) {
      return res.status(400).json({
        success: false,
        message: 'statusHistory is managed automatically and cannot be modified directly.',
      });
    }

    const trackingPayload = body.tracking !== undefined ? body.tracking : body;
    const trackingUpdates = sanitizeTrackingUpdates({
      carrier: trackingPayload.carrier,
      trackingNumber: trackingPayload.trackingNumber,
      trackingUrl: trackingPayload.trackingUrl,
      estimatedDeliveryDate: trackingPayload.estimatedDeliveryDate,
    });

    if (Object.keys(trackingUpdates).length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Provide at least one tracking field (carrier, trackingNumber, trackingUrl, estimatedDeliveryDate).',
      });
    }

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (order.status === ORDER_STATUSES.CANCELLED) {
      return res.status(400).json({
        success: false,
        message: 'Cannot update tracking details for a CANCELLED order.',
      });
    }

    if (!order.tracking) {
      order.tracking = {};
    }
    Object.assign(order.tracking, trackingUpdates);

    await order.save();

    return res.status(200).json({
      success: true,
      message: 'Order tracking details updated successfully.',
      orderId: order._id,
      orderNumber: order.orderNumber,
      status: order.status,
      tracking: order.tracking,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid tracking data.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to update order tracking details.',
    });
  }
}
