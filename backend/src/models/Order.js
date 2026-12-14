import mongoose from 'mongoose';
import { TEXT_LIMITS, legacySafeMaxLengthValidator } from '../utils/textValidation.js';

export const ORDER_STATUSES = {
  PENDING: 'PENDING',
  CONFIRMED: 'CONFIRMED',
  PROCESSING: 'PROCESSING',
  SHIPPED: 'SHIPPED',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
};

export const ALLOWED_STATUS_TRANSITIONS = {
  [ORDER_STATUSES.PENDING]: [ORDER_STATUSES.CONFIRMED, ORDER_STATUSES.CANCELLED],
  [ORDER_STATUSES.CONFIRMED]: [
    ORDER_STATUSES.PROCESSING,
    ORDER_STATUSES.SHIPPED,
    ORDER_STATUSES.CANCELLED,
  ],
  [ORDER_STATUSES.PROCESSING]: [ORDER_STATUSES.SHIPPED, ORDER_STATUSES.CANCELLED],
  [ORDER_STATUSES.SHIPPED]: [ORDER_STATUSES.DELIVERED],
  [ORDER_STATUSES.DELIVERED]: [],
  [ORDER_STATUSES.CANCELLED]: [],
};

export function normalizeOrderStatus(status) {
  if (!status || typeof status !== 'string') return null;
  const cleaned = status.trim().toUpperCase().replace(/[\s-]+/g, '_');
  return Object.values(ORDER_STATUSES).includes(cleaned) ? cleaned : null;
}

const orderItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product ID is required'],
    },
    productName: {
      type: String,
      required: [true, 'Product name is required'],
      trim: true,
      validate: legacySafeMaxLengthValidator('productName', TEXT_LIMITS.PRODUCT_NAME, {
        isSubdoc: true,
        label: 'Product name',
      }),
    },
    sku: {
      type: String,
      required: [true, 'Product SKU is required'],
      uppercase: true,
      trim: true,
      validate: legacySafeMaxLengthValidator('sku', TEXT_LIMITS.SKU, {
        isSubdoc: true,
        label: 'Product SKU',
      }),
    },
    packSize: {
      type: String,
      trim: true,
      default: '',
      validate: legacySafeMaxLengthValidator('packSize', TEXT_LIMITS.PACK_SIZE, {
        isSubdoc: true,
        label: 'Pack size',
      }),
    },
    quantity: {
      type: Number,
      required: [true, 'Quantity is required'],
      min: [1, 'Quantity must be at least 1'],
    },
    unitPrice: {
      type: Number,
      required: [true, 'Unit price is required'],
      min: [0, 'Unit price cannot be negative'],
    },
    lineTotal: {
      type: Number,
      required: [true, 'Line total is required'],
      min: [0, 'Line total cannot be negative'],
    },
  },
  { _id: false }
);

const statusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: {
        values: Object.values(ORDER_STATUSES),
        message: 'Invalid order status in history',
      },
      required: true,
    },
    note: {
      type: String,
      trim: true,
      default: '',
      validate: legacySafeMaxLengthValidator('note', TEXT_LIMITS.STATUS_NOTE, {
        isSubdoc: true,
        label: 'Status note',
      }),
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    changedByRole: {
      type: String,
      enum: ['ADMIN', 'SALES_EXECUTIVE'],
      required: true,
    },
    changedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
  },
  { _id: false }
);

const trackingSchema = new mongoose.Schema(
  {
    carrier: {
      type: String,
      trim: true,
      default: '',
      validate: legacySafeMaxLengthValidator('carrier', TEXT_LIMITS.CARRIER, {
        isSubdoc: true,
        subdocRootPath: 'tracking.carrier',
        label: 'tracking.carrier',
      }),
    },
    trackingNumber: {
      type: String,
      trim: true,
      default: '',
      validate: legacySafeMaxLengthValidator('trackingNumber', TEXT_LIMITS.TRACKING_NUMBER, {
        isSubdoc: true,
        subdocRootPath: 'tracking.trackingNumber',
        label: 'tracking.trackingNumber',
      }),
    },
    trackingUrl: {
      type: String,
      trim: true,
      default: '',
      validate: legacySafeMaxLengthValidator('trackingUrl', TEXT_LIMITS.URL, {
        isSubdoc: true,
        subdocRootPath: 'tracking.trackingUrl',
        label: 'tracking.trackingUrl',
      }),
    },
    estimatedDeliveryDate: {
      type: Date,
      default: null,
    },
    shippedAt: {
      type: Date,
      default: null,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    customerName: {
      type: String,
      required: [true, 'Customer name is required'],
      trim: true,
      validate: legacySafeMaxLengthValidator('customerName', TEXT_LIMITS.CUSTOMER_NAME, {
        label: 'Customer name',
      }),
    },
    customerEmail: {
      type: String,
      required: [true, 'Customer email is required'],
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid customer email address'],
      validate: legacySafeMaxLengthValidator('customerEmail', TEXT_LIMITS.EMAIL, {
        label: 'Customer email',
      }),
    },
    customerPhone: {
      type: String,
      required: [true, 'Customer phone is required'],
      trim: true,
      validate: legacySafeMaxLengthValidator('customerPhone', TEXT_LIMITS.PHONE, {
        label: 'Customer phone',
      }),
    },
    deliveryAddress: {
      type: String,
      required: [true, 'Delivery address is required'],
      trim: true,
      validate: legacySafeMaxLengthValidator('deliveryAddress', TEXT_LIMITS.DELIVERY_ADDRESS, {
        label: 'Delivery address',
      }),
    },
    items: {
      type: [orderItemSchema],
      validate: {
        validator(val) {
          return Array.isArray(val) && val.length > 0;
        },
        message: 'Order must contain at least one product item',
      },
    },
    subtotal: {
      type: Number,
      required: true,
      min: [0, 'Subtotal cannot be negative'],
    },
    totalAmount: {
      type: Number,
      required: true,
      min: [0, 'Total amount cannot be negative'],
    },
    status: {
      type: String,
      enum: {
        values: Object.values(ORDER_STATUSES),
        message: 'Invalid order status',
      },
      default: ORDER_STATUSES.PENDING,
      required: true,
    },
    stockDeducted: {
      type: Boolean,
      default: false,
    },
    stockRestored: {
      type: Boolean,
      default: false,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
      validate: legacySafeMaxLengthValidator('notes', TEXT_LIMITS.NOTES, {
        label: 'Notes',
      }),
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    createdByRole: {
      type: String,
      enum: ['ADMIN', 'SALES_EXECUTIVE'],
      required: true,
    },
    confirmedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
    tracking: {
      type: trackingSchema,
      default: () => ({}),
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

orderSchema.index({ createdBy: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });

const Order = mongoose.model('Order', orderSchema);

export default Order;
