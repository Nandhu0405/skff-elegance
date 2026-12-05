import mongoose from 'mongoose';

export const QUOTATION_STATUSES = {
  NEW: 'NEW',
  UNDER_REVIEW: 'UNDER_REVIEW',
  QUOTED: 'QUOTED',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
};

export const ALLOWED_QUOTATION_TRANSITIONS = {
  [QUOTATION_STATUSES.NEW]: [
    QUOTATION_STATUSES.UNDER_REVIEW,
    QUOTATION_STATUSES.QUOTED,
    QUOTATION_STATUSES.REJECTED,
  ],
  [QUOTATION_STATUSES.UNDER_REVIEW]: [
    QUOTATION_STATUSES.QUOTED,
    QUOTATION_STATUSES.REJECTED,
  ],
  [QUOTATION_STATUSES.QUOTED]: [
    QUOTATION_STATUSES.ACCEPTED,
    QUOTATION_STATUSES.REJECTED,
  ],
  [QUOTATION_STATUSES.ACCEPTED]: [],
  [QUOTATION_STATUSES.REJECTED]: [],
};

export function normalizeQuotationStatus(status) {
  if (!status || typeof status !== 'string') return null;
  const cleaned = status.trim().toUpperCase().replace(/[\s-]+/g, '_');
  return Object.values(QUOTATION_STATUSES).includes(cleaned) ? cleaned : null;
}

const quotationItemSchema = new mongoose.Schema(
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
    },
    sku: {
      type: String,
      required: [true, 'Product SKU is required'],
      uppercase: true,
      trim: true,
    },
    quantity: {
      type: Number,
      required: [true, 'Requested quantity is required'],
      min: [1, 'Requested quantity must be at least 1'],
    },
    packSize: {
      type: String,
      trim: true,
      default: '',
    },
    unitPrice: {
      type: Number,
      min: [0, 'Unit price cannot be negative'],
      default: null,
    },
    lineTotal: {
      type: Number,
      min: [0, 'Line total cannot be negative'],
      default: null,
    },
  },
  { _id: false }
);

const quotationSchema = new mongoose.Schema(
  {
    quotationNumber: {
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
    },
    customerEmail: {
      type: String,
      required: [true, 'Customer email is required'],
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid customer email address'],
    },
    customerPhone: {
      type: String,
      required: [true, 'Customer phone is required'],
      trim: true,
    },
    companyName: {
      type: String,
      trim: true,
      default: '',
    },
    deliveryAddress: {
      type: String,
      required: [true, 'Delivery address is required'],
      trim: true,
    },
    items: {
      type: [quotationItemSchema],
      validate: {
        validator(val) {
          return Array.isArray(val) && val.length > 0;
        },
        message: 'Quotation must contain at least one product item',
      },
    },
    subtotal: {
      type: Number,
      min: [0, 'Subtotal cannot be negative'],
      default: null,
    },
    totalAmount: {
      type: Number,
      min: [0, 'Total amount cannot be negative'],
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    adminNotes: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: {
        values: Object.values(QUOTATION_STATUSES),
        message: 'Invalid quotation status',
      },
      default: QUOTATION_STATUSES.NEW,
      required: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    quotedAt: {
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

quotationSchema.index({ requestedBy: 1, createdAt: -1 });
quotationSchema.index({ status: 1, createdAt: -1 });

const Quotation = mongoose.model('Quotation', quotationSchema);

export default Quotation;
