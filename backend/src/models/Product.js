import mongoose from 'mongoose';
import {
  TEXT_LIMITS,
  legacySafeMaxLengthValidator,
  legacySafeStringArrayValidator,
  validateHttpUrl,
} from '../utils/textValidation.js';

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

/**
 * Reconciles stockQuantity and availabilityStatus so they never contradict:
 * - stockQuantity must be a non-negative finite number
 * - stockQuantity > 0 requires IN_STOCK
 * - stockQuantity === 0 cannot be IN_STOCK, and never forces OUT_OF_STOCK automatically
 */
export function reconcileStockAndAvailability({
  stockQuantity,
  availabilityStatus,
  currentStatus = AVAILABILITY_STATUSES.AVAILABLE_ON_REQUEST,
  hasExplicitStatus = false,
}) {
  if (
    typeof stockQuantity !== 'number' ||
    !Number.isFinite(stockQuantity) ||
    stockQuantity < 0
  ) {
    return { error: 'stockQuantity must be a non-negative number.' };
  }

  if (stockQuantity > 0) {
    if (hasExplicitStatus && availabilityStatus !== AVAILABILITY_STATUSES.IN_STOCK) {
      return {
        error: 'availabilityStatus must be IN_STOCK when stockQuantity is greater than 0.',
      };
    }
    return {
      stockQuantity,
      availabilityStatus: AVAILABILITY_STATUSES.IN_STOCK,
    };
  }

  // stockQuantity === 0
  if (hasExplicitStatus) {
    if (availabilityStatus === AVAILABILITY_STATUSES.IN_STOCK) {
      return {
        error:
          'availabilityStatus cannot be IN_STOCK when stockQuantity is 0. Use AVAILABLE_ON_REQUEST or OUT_OF_STOCK.',
      };
    }
    return {
      stockQuantity: 0,
      availabilityStatus,
    };
  }

  const nextStatus =
    currentStatus === AVAILABILITY_STATUSES.OUT_OF_STOCK ||
    currentStatus === AVAILABILITY_STATUSES.AVAILABLE_ON_REQUEST
      ? currentStatus
      : AVAILABILITY_STATUSES.AVAILABLE_ON_REQUEST;

  return {
    stockQuantity: 0,
    availabilityStatus: nextStatus,
  };
}

/**
 * Validates that a supplied product image URL uses only http: or https: and is well-formed.
 * Never fetches, downloads, or executes remote URLs.
 */
export function validateProductImageUrl(value) {
  return validateHttpUrl(value, 'Product image URL');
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
      validate: legacySafeMaxLengthValidator('description', TEXT_LIMITS.PRODUCT_DESCRIPTION, {
        label: 'Product description',
      }),
    },
    applications: {
      type: [String],
      default: [],
      validate: legacySafeStringArrayValidator(
        'applications',
        TEXT_LIMITS.APPLICATIONS_MAX_ITEMS,
        TEXT_LIMITS.APPLICATION_ITEM,
        'Applications'
      ),
    },
    packSizes: {
      type: [String],
      default: [],
      validate: legacySafeStringArrayValidator(
        'packSizes',
        TEXT_LIMITS.PACK_SIZES_MAX_ITEMS,
        TEXT_LIMITS.PACK_SIZE,
        'Pack sizes'
      ),
    },
    image: {
      type: String,
      trim: true,
      default: '',
      validate: {
        validator(value) {
          if (this && this.isNew === false && typeof this.isModified === 'function' && !this.isModified('image')) {
            return true;
          }
          if (value === '') return true;
          return validateProductImageUrl(value).valid;
        },
        message: (props) => validateProductImageUrl(props.value).message,
      },
    },
    availabilityStatus: {
      type: String,
      enum: {
        values: Object.values(AVAILABILITY_STATUSES),
        message: 'Availability status must be IN_STOCK, AVAILABLE_ON_REQUEST, or OUT_OF_STOCK',
      },
      default: AVAILABILITY_STATUSES.AVAILABLE_ON_REQUEST,
      required: true,
    },
    stockQuantity: {
      type: Number,
      default: 0,
      min: [0, 'Stock quantity cannot be negative'],
      validate: {
        validator(val) {
          return typeof val === 'number' && Number.isFinite(val);
        },
        message: 'Stock quantity must be a finite number',
      },
    },
    price: {
      type: Number,
      required: [true, 'Product price is required'],
      min: [0, 'Product price cannot be negative'],
      validate: {
        validator(val) {
          return typeof val === 'number' && Number.isFinite(val);
        },
        message: 'Product price must be a finite number',
      },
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
