import mongoose from 'mongoose';
import Product, {
  normalizeCategory,
  normalizeAvailabilityStatus,
  reconcileStockAndAvailability,
  validateProductImageUrl,
  AVAILABILITY_STATUSES,
} from '../models/Product.js';
import { USER_ROLES } from '../models/User.js';
import { parsePaginationParams, buildPaginationMeta } from '../utils/pagination.js';
import {
  TEXT_LIMITS,
  validateTextField,
  validateStringArrayField,
} from '../utils/textValidation.js';

function parseNonNegativePrice(value) {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') {
    return null;
  }
  if (typeof value === 'string' && !value.trim()) {
    return null;
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return null;
  }
  return Number(num.toFixed(2));
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * POST /api/products
 * Admin-only: Create a new product.
 */
export async function addProduct(req, res) {
  try {
    const {
      productName,
      sku,
      productCode,
      SKU,
      category,
      description,
      applications,
      packSizes,
      image,
      availabilityStatus,
      stockQuantity,
      price,
      isActive,
    } = req.body || {};

    if (req.user && req.user.role !== USER_ROLES.ADMIN) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Only ADMIN can create products and set prices.',
      });
    }

    const rawSku = sku ?? productCode ?? SKU;

    const productNameCheck = validateTextField(productName, 'productName', TEXT_LIMITS.PRODUCT_NAME, {
      required: true,
    });
    if (productNameCheck.error) {
      return res.status(400).json({ success: false, message: productNameCheck.error });
    }
    const skuCheck = validateTextField(rawSku, 'SKU / productCode', TEXT_LIMITS.SKU, {
      required: true,
    });
    if (skuCheck.error) {
      return res.status(400).json({ success: false, message: skuCheck.error });
    }
    if (!category || typeof category !== 'string' || !category.trim()) {
      return res.status(400).json({ success: false, message: 'category is required.' });
    }
    const descriptionCheck = validateTextField(
      description,
      'description',
      TEXT_LIMITS.PRODUCT_DESCRIPTION,
      { required: true }
    );
    if (descriptionCheck.error) {
      return res.status(400).json({ success: false, message: descriptionCheck.error });
    }

    const parsedPrice = parseNonNegativePrice(price);
    if (parsedPrice === null) {
      return res.status(400).json({
        success: false,
        message: 'price is required and must be a non-negative number.',
      });
    }

    const normalizedCategory = normalizeCategory(category);
    if (!normalizedCategory) {
      return res.status(400).json({
        success: false,
        message: 'Invalid category. Allowed values are Flavours and Fragrances.',
      });
    }

    let parsedStock = 0;
    if (stockQuantity !== undefined) {
      parsedStock = parseNonNegativePrice(stockQuantity);
      if (parsedStock === null) {
        return res.status(400).json({
          success: false,
          message: 'stockQuantity must be a non-negative number.',
        });
      }
    }

    const hasExplicitStatus =
      availabilityStatus !== undefined &&
      availabilityStatus !== null &&
      String(availabilityStatus).trim() !== '';

    let requestedStatus = AVAILABILITY_STATUSES.AVAILABLE_ON_REQUEST;
    if (hasExplicitStatus) {
      requestedStatus = normalizeAvailabilityStatus(availabilityStatus);
      if (!requestedStatus) {
        return res.status(400).json({
          success: false,
          message: 'Invalid availabilityStatus. Allowed values are IN_STOCK, AVAILABLE_ON_REQUEST, and OUT_OF_STOCK.',
        });
      }
    }

    const reconciled = reconcileStockAndAvailability({
      stockQuantity: parsedStock,
      availabilityStatus: requestedStatus,
      currentStatus: AVAILABILITY_STATUSES.AVAILABLE_ON_REQUEST,
      hasExplicitStatus,
    });
    if (reconciled.error) {
      return res.status(400).json({ success: false, message: reconciled.error });
    }
    const normalizedStatus = reconciled.availabilityStatus;

    const applicationsCheck = validateStringArrayField(
      applications,
      'applications',
      TEXT_LIMITS.APPLICATIONS_MAX_ITEMS,
      TEXT_LIMITS.APPLICATION_ITEM
    );
    if (applicationsCheck.error) {
      return res.status(400).json({
        success: false,
        message: applicationsCheck.error,
      });
    }

    const packSizesCheck = validateStringArrayField(
      packSizes,
      'packSizes',
      TEXT_LIMITS.PACK_SIZES_MAX_ITEMS,
      TEXT_LIMITS.PACK_SIZE
    );
    if (packSizesCheck.error) {
      return res.status(400).json({
        success: false,
        message: packSizesCheck.error,
      });
    }

    let validatedImage = '';
    if (image !== undefined) {
      const imageCheck = validateProductImageUrl(image);
      if (!imageCheck.valid) {
        return res.status(400).json({
          success: false,
          message: imageCheck.message,
        });
      }
      validatedImage = imageCheck.url;
    }

    const normalizedSku = skuCheck.value.toUpperCase();
    const existingProduct = await Product.findOne({ sku: normalizedSku });
    if (existingProduct) {
      return res.status(409).json({
        success: false,
        message: 'A product with this SKU / productCode already exists.',
      });
    }

    const product = await Product.create({
      productName: productNameCheck.value,
      sku: normalizedSku,
      category: normalizedCategory,
      description: descriptionCheck.value,
      applications: applicationsCheck.value || [],
      packSizes: packSizesCheck.value || [],
      image: validatedImage,
      availabilityStatus: normalizedStatus,
      stockQuantity: reconciled.stockQuantity,
      price: parsedPrice,
      isActive: typeof isActive === 'boolean' ? isActive : true,
    });

    return res.status(201).json({
      success: true,
      message: 'Product created successfully.',
      product,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'A product with this SKU / productCode already exists.',
      });
    }
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid product data.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to create product.',
    });
  }
}

/**
 * GET /api/products
 * Admin & Sales Executive: List products with search by productName, SKU, and category.
 */
export async function getAllProducts(req, res) {
  try {
    const pagination = parsePaginationParams(req.query);
    if (pagination.error) {
      return res.status(400).json({ success: false, message: pagination.error });
    }

    const {
      search,
      q,
      productName,
      sku,
      productCode,
      category,
      availabilityStatus,
      isActive,
    } = req.query || {};

    const filter = {};

    const searchTerm = search || q;
    if (searchTerm && String(searchTerm).trim()) {
      const regex = new RegExp(escapeRegex(String(searchTerm).trim()), 'i');
      filter.$or = [
        { productName: regex },
        { sku: regex },
        { category: regex },
      ];
    }

    if (productName && String(productName).trim()) {
      filter.productName = new RegExp(escapeRegex(String(productName).trim()), 'i');
    }

    const skuQuery = sku || productCode;
    if (skuQuery && String(skuQuery).trim()) {
      filter.sku = new RegExp(escapeRegex(String(skuQuery).trim()), 'i');
    }

    if (category && String(category).trim() && String(category).trim().toUpperCase() !== 'ALL') {
      const normalizedCategory = normalizeCategory(category);
      if (!normalizedCategory) {
        return res.status(400).json({
          success: false,
          message: 'Invalid category filter. Allowed values are Flavours and Fragrances.',
        });
      }
      filter.category = normalizedCategory;
    }

    if (availabilityStatus && String(availabilityStatus).trim()) {
      const normalizedStatus = normalizeAvailabilityStatus(availabilityStatus);
      if (!normalizedStatus) {
        return res.status(400).json({
          success: false,
          message: 'Invalid availabilityStatus filter.',
        });
      }
      filter.availabilityStatus = normalizedStatus;
    }

    if (isActive !== undefined && String(isActive).trim() !== '') {
      if (isActive === 'true' || isActive === true) filter.isActive = true;
      else if (isActive === 'false' || isActive === false) filter.isActive = false;
    }

    const [totalRecords, products] = await Promise.all([
      Product.countDocuments(filter),
      Product.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
    ]);

    return res.status(200).json({
      success: true,
      count: products.length,
      pagination: buildPaginationMeta({
        totalRecords,
        page: pagination.page,
        limit: pagination.limit,
      }),
      products,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve products.',
    });
  }
}

/**
 * GET /api/products/:id
 * Admin & Sales Executive: Retrieve a single product by MongoDB ID.
 */
export async function getProductById(req, res) {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid product ID format.',
      });
    }

    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    return res.status(200).json({
      success: true,
      product,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve product.',
    });
  }
}

/**
 * PUT /api/products/:id
 * Admin-only: Update an existing product.
 */
export async function updateProduct(req, res) {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid product ID format.',
      });
    }

    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    const {
      productName,
      sku,
      productCode,
      SKU,
      category,
      description,
      applications,
      packSizes,
      image,
      availabilityStatus,
      stockQuantity,
      price,
      isActive,
    } = req.body || {};

    if (price !== undefined) {
      if (req.user && req.user.role !== USER_ROLES.ADMIN) {
        return res.status(403).json({
          success: false,
          message: 'Access denied. Only ADMIN can update product prices.',
        });
      }
      const parsedPrice = parseNonNegativePrice(price);
      if (parsedPrice === null) {
        return res.status(400).json({
          success: false,
          message: 'price must be a non-negative number.',
        });
      }
      product.price = parsedPrice;
    }

    if (productName !== undefined) {
      const nameCheck = validateTextField(productName, 'productName', TEXT_LIMITS.PRODUCT_NAME, {
        required: true,
        emptyError: 'productName cannot be empty.',
      });
      if (nameCheck.error) {
        return res.status(400).json({ success: false, message: nameCheck.error });
      }
      product.productName = nameCheck.value;
    }

    const rawSku = sku ?? productCode ?? SKU;
    if (rawSku !== undefined) {
      const skuCheck = validateTextField(rawSku, 'SKU / productCode', TEXT_LIMITS.SKU, {
        required: true,
        emptyError: 'SKU / productCode cannot be empty.',
      });
      if (skuCheck.error) {
        return res.status(400).json({ success: false, message: skuCheck.error });
      }
      const normalizedSku = skuCheck.value.toUpperCase();
      if (normalizedSku !== product.sku) {
        const duplicate = await Product.findOne({ sku: normalizedSku, _id: { $ne: id } });
        if (duplicate) {
          return res.status(409).json({
            success: false,
            message: 'A product with this SKU / productCode already exists.',
          });
        }
        product.sku = normalizedSku;
      }
    }

    if (category !== undefined) {
      const normalizedCategory = normalizeCategory(category);
      if (!normalizedCategory) {
        return res.status(400).json({
          success: false,
          message: 'Invalid category. Allowed values are Flavours and Fragrances.',
        });
      }
      product.category = normalizedCategory;
    }

    if (description !== undefined) {
      const descCheck = validateTextField(
        description,
        'description',
        TEXT_LIMITS.PRODUCT_DESCRIPTION,
        {
          required: true,
          emptyError: 'description cannot be empty.',
        }
      );
      if (descCheck.error) {
        return res.status(400).json({ success: false, message: descCheck.error });
      }
      product.description = descCheck.value;
    }

    if (applications !== undefined) {
      const applicationsCheck = validateStringArrayField(
        applications,
        'applications',
        TEXT_LIMITS.APPLICATIONS_MAX_ITEMS,
        TEXT_LIMITS.APPLICATION_ITEM
      );
      if (applicationsCheck.error) {
        return res.status(400).json({
          success: false,
          message: applicationsCheck.error,
        });
      }
      product.applications = applicationsCheck.value;
    }

    if (packSizes !== undefined) {
      const packSizesCheck = validateStringArrayField(
        packSizes,
        'packSizes',
        TEXT_LIMITS.PACK_SIZES_MAX_ITEMS,
        TEXT_LIMITS.PACK_SIZE
      );
      if (packSizesCheck.error) {
        return res.status(400).json({
          success: false,
          message: packSizesCheck.error,
        });
      }
      product.packSizes = packSizesCheck.value;
    }

    if (image !== undefined) {
      const imageCheck = validateProductImageUrl(image);
      if (!imageCheck.valid) {
        return res.status(400).json({
          success: false,
          message: imageCheck.message,
        });
      }
      product.image = imageCheck.url;
    }

    const hasExplicitStatus = availabilityStatus !== undefined;
    let nextStatus = product.availabilityStatus;
    if (hasExplicitStatus) {
      const normalizedStatus = normalizeAvailabilityStatus(availabilityStatus);
      if (!normalizedStatus) {
        return res.status(400).json({
          success: false,
          message: 'Invalid availabilityStatus. Allowed values are IN_STOCK, AVAILABLE_ON_REQUEST, and OUT_OF_STOCK.',
        });
      }
      nextStatus = normalizedStatus;
    }

    let nextStock = product.stockQuantity ?? 0;
    if (stockQuantity !== undefined) {
      const parsedStock = parseNonNegativePrice(stockQuantity);
      if (parsedStock === null) {
        return res.status(400).json({
          success: false,
          message: 'stockQuantity must be a non-negative number.',
        });
      }
      nextStock = parsedStock;
    }

    if (hasExplicitStatus || stockQuantity !== undefined) {
      const reconciled = reconcileStockAndAvailability({
        stockQuantity: nextStock,
        availabilityStatus: nextStatus,
        currentStatus: product.availabilityStatus,
        hasExplicitStatus,
      });
      if (reconciled.error) {
        return res.status(400).json({ success: false, message: reconciled.error });
      }
      product.stockQuantity = reconciled.stockQuantity;
      product.availabilityStatus = reconciled.availabilityStatus;
    }

    if (isActive !== undefined) {
      if (typeof isActive !== 'boolean') {
        return res.status(400).json({ success: false, message: 'isActive must be a boolean.' });
      }
      product.isActive = isActive;
    }

    await product.save();

    return res.status(200).json({
      success: true,
      message: 'Product updated successfully.',
      product,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'A product with this SKU / productCode already exists.',
      });
    }
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid product update data.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to update product.',
    });
  }
}

/**
 * DELETE /api/products/:id
 * Admin-only: Delete a product by ID.
 */
export async function deleteProduct(req, res) {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid product ID format.',
      });
    }

    const deletedProduct = await Product.findByIdAndDelete(id);
    if (!deletedProduct) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Product deleted successfully.',
      product: deletedProduct,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to delete product.',
    });
  }
}
