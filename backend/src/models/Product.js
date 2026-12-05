import mongoose from 'mongoose';

export const PRODUCT_CATEGORIES = {
  FLAVOURS: 'Flavours',
  FRAGRANCES: 'Fragrances',
};

export const AVAILABILITY_STATUSES = {
  IN_STOCK: 'IN_STOCK',
  AVAILABLE_ON_REQUEST: 'AVAILABLE_ON_REQUEST',
  OUT_OF_STOCK: 'OUT_OF_STOCK',
};

/**
 * Normalizes category input to 'Flavours' or 'Fragrances'.
 */
export function normalizeCategory(category) {
  if (!category || typeof category !== 'string') return null;
  const cleaned = category.trim().toLowerCase();
  if (cleaned === 'flavours' || cleaned === 'flavour') return PRODUCT_CATEGORIES.FLAVOURS;
  if (cleaned === 'fragrances' || cleaned === 'fragrance') return PRODUCT_CATEGORIES.FRAGRANCES;
  return null;
}

/**
 * Normalizes availability status input to one of AVAILABILITY_STATUSES.
 */
export function normalizeAvailabilityStatus(status) {
  if (!status || typeof status !== 'string') return null;
  const cleaned = status.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (Object.values(AVAILABILITY_STATUSES).includes(cleaned)) {
    return cleaned;
  }
  return null;
}

const productSchema = new mongoose.Schema(
  {
    productName: {
      type: String,
      required: [true, 'Product name is required'],
      trim: true,
      minlength: [2, 'Product name must be at least 2 characters'],
      maxlength: [150, 'Product name cannot exceed 150 characters'],
    },
    sku: {
      type: String,
      alias: 'productCode',
      required: [true, 'SKU / productCode is required'],
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: [60, 'SKU / productCode cannot exceed 60 characters'],
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      enum: {
        values: Object.values(PRODUCT_CATEGORIES),
        message: 'Category must be either Flavours or Fragrances',
      },
    },
    description: {
      type: String,
      required: [true, 'Product description is required'],
      trim: true,
    },
    applications: {
      type: [String],
      default: [],
    },
    packSizes: {
      type: [String],
      default: [],
    },
    image: {
      type: String,
      trim: true,
      default: '',
    },
    availabilityStatus: {
      type: String,
      enum: {
        values: Object.values(AVAILABILITY_STATUSES),
        message: 'Availability status must be IN_STOCK, AVAILABLE_ON_REQUEST, or OUT_OF_STOCK',
      },
      default: AVAILABILITY_STATUSES.IN_STOCK,
      required: true,
    },
    stockQuantity: {
      type: Number,
      default: 0,
      min: [0, 'Stock quantity cannot be negative'],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        ret.id = ret._id;
        ret.productCode = ret.sku;
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      virtuals: true,
      transform(_doc, ret) {
        ret.id = ret._id;
        ret.productCode = ret.sku;
        delete ret.__v;
        return ret;
      },
    },
  }
);

productSchema.index({ productName: 1, category: 1 });

const Product = mongoose.model('Product', productSchema);

export default Product;
