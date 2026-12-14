import mongoose from 'mongoose';
import { TEXT_LIMITS, legacySafeMaxLengthValidator } from '../utils/textValidation.js';

export const SAMPLE_REQUEST_STATUSES = {
  NEW: 'NEW',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  DISPATCHED: 'DISPATCHED',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
};

export const ALLOWED_SAMPLE_TRANSITIONS = {
  [SAMPLE_REQUEST_STATUSES.NEW]: [
    SAMPLE_REQUEST_STATUSES.UNDER_REVIEW,
    SAMPLE_REQUEST_STATUSES.CANCELLED,
  ],
  [SAMPLE_REQUEST_STATUSES.UNDER_REVIEW]: [
    SAMPLE_REQUEST_STATUSES.APPROVED,
    SAMPLE_REQUEST_STATUSES.REJECTED,
    SAMPLE_REQUEST_STATUSES.CANCELLED,
  ],
  [SAMPLE_REQUEST_STATUSES.APPROVED]: [SAMPLE_REQUEST_STATUSES.DISPATCHED],
  [SAMPLE_REQUEST_STATUSES.DISPATCHED]: [SAMPLE_REQUEST_STATUSES.DELIVERED],
  [SAMPLE_REQUEST_STATUSES.REJECTED]: [],
  [SAMPLE_REQUEST_STATUSES.DELIVERED]: [],
  [SAMPLE_REQUEST_STATUSES.CANCELLED]: [],
};

export function normalizeSampleRequestStatus(status) {
  if (!status || typeof status !== 'string') return null;
  const cleaned = status.trim().toUpperCase().replace(/[\s-]+/g, '_');
  return Object.values(SAMPLE_REQUEST_STATUSES).includes(cleaned) ? cleaned : null;
}

const sampleItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product reference is required'],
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
      required: [true, 'Pack size is required'],
      trim: true,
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
    notes: {
      type: String,
      trim: true,
      default: '',
      validate: legacySafeMaxLengthValidator('notes', TEXT_LIMITS.ITEM_NOTES, {
        isSubdoc: true,
        label: 'Item notes',
      }),
    },
  },
  { _id: false }
);

const sampleRequestSchema = new mongoose.Schema(
  {
    sampleRequestNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    requestedByRole: {
      type: String,
      enum: ['ADMIN', 'SALES_EXECUTIVE'],
      required: true,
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
    companyName: {
      type: String,
      trim: true,
      default: '',
      validate: legacySafeMaxLengthValidator('companyName', TEXT_LIMITS.COMPANY_NAME, {
        label: 'Company name',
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
      type: [sampleItemSchema],
      validate: {
        validator(val) {
          return Array.isArray(val) && val.length > 0;
        },
        message: 'Sample request must contain at least one product item',
      },
    },
    requestNotes: {
      type: String,
      trim: true,
      default: '',
      validate: legacySafeMaxLengthValidator('requestNotes', TEXT_LIMITS.NOTES, {
        label: 'Request notes',
      }),
    },
    adminNotes: {
      type: String,
      trim: true,
      default: '',
      validate: legacySafeMaxLengthValidator('adminNotes', TEXT_LIMITS.NOTES, {
        label: 'Admin notes',
      }),
    },
    status: {
      type: String,
      enum: {
        values: Object.values(SAMPLE_REQUEST_STATUSES),
        message: 'Invalid sample request status',
      },
      default: SAMPLE_REQUEST_STATUSES.NEW,
      required: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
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

sampleRequestSchema.index({ requestedBy: 1, createdAt: -1 });
sampleRequestSchema.index({ status: 1, createdAt: -1 });

const SampleRequest = mongoose.model('SampleRequest', sampleRequestSchema);

export default SampleRequest;
