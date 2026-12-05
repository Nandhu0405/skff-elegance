import mongoose from 'mongoose';
import Product, {
  normalizeCategory,
  normalizeAvailabilityStatus,
  AVAILABILITY_STATUSES,
} from '../models/Product.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeStringArray(input) {
  if (input === undefined) return undefined;
  if (Array.isArray(input)) {
    return input.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof input === 'string') {
    return input
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return null;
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
      isActive,
    } = req.body || {};

    const rawSku = sku ?? productCode ?? SKU;

    if (!productName || !String(productName).trim()) {
      return res.status(400).json({ success: false, message: 'productName is required.' });
    }
    if (!rawSku || !String(rawSku).trim()) {
      return res.status(400).json({ success: false, message: 'SKU / productCode is required.' });
    }
    if (!category || !String(category).trim()) {
      return res.status(400).json({ success: false, message: 'category is required.' });
    }
    if (!description || !String(description).trim()) {
      return res.status(400).json({ success: false, message: 'description is required.' });
    }

    const normalizedCategory = normalizeCategory(category);
    if (!normalizedCategory) {
      return res.status(400).json({
        success: false,
        message: 'Invalid category. Allowed values are Flavours and Fragrances.',
      });
    }

    let normalizedStatus = AVAILABILITY_STATUSES.IN_STOCK;
    if (availabilityStatus !== undefined && availabilityStatus !== null && String(availabilityStatus).trim() !== '') {
      normalizedStatus = normalizeAvailabilityStatus(availabilityStatus);
      if (!normalizedStatus) {
        return res.status(400).json({
          success: false,
          message: 'Invalid availabilityStatus. Allowed values are IN_STOCK, AVAILABLE_ON_REQUEST, and OUT_OF_STOCK.',
        });
      }
    }

    const parsedApplications = normalizeStringArray(applications);
    if (applications !== undefined && parsedApplications === null) {
      return res.status(400).json({
        success: false,
        message: 'applications must be an array of strings or a comma-separated string.',
      });
    }

    const parsedPackSizes = normalizeStringArray(packSizes);
    if (packSizes !== undefined && parsedPackSizes === null) {
      return res.status(400).json({
        success: false,
        message: 'packSizes must be an array of strings or a comma-separated string.',
      });
    }

    const normalizedSku = String(rawSku).trim().toUpperCase();
    const existingProduct = await Product.findOne({ sku: normalizedSku });
    if (existingProduct) {
      return res.status(409).json({
        success: false,
        message: 'A product with this SKU / productCode already exists.',
      });
    }

    const product = await Product.create({
      productName: String(productName).trim(),
      sku: normalizedSku,
      category: normalizedCategory,
      description: String(description).trim(),
      applications: parsedApplications || [],
      packSizes: parsedPackSizes || [],
      image: image ? String(image).trim() : '',
      availabilityStatus: normalizedStatus,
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

    const products = await Product.find(filter).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: products.length,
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
      isActive,
    } = req.body || {};

    if (productName !== undefined) {
      if (!String(productName).trim()) {
        return res.status(400).json({ success: false, message: 'productName cannot be empty.' });
      }
      product.productName = String(productName).trim();
    }

    const rawSku = sku ?? productCode ?? SKU;
    if (rawSku !== undefined) {
      const normalizedSku = String(rawSku).trim().toUpperCase();
      if (!normalizedSku) {
        return res.status(400).json({ success: false, message: 'SKU / productCode cannot be empty.' });
      }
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
      if (!String(description).trim()) {
        return res.status(400).json({ success: false, message: 'description cannot be empty.' });
      }
      product.description = String(description).trim();
    }

    if (applications !== undefined) {
      const parsedApplications = normalizeStringArray(applications);
      if (parsedApplications === null) {
        return res.status(400).json({
          success: false,
          message: 'applications must be an array of strings or a comma-separated string.',
        });
      }
      product.applications = parsedApplications;
    }

    if (packSizes !== undefined) {
      const parsedPackSizes = normalizeStringArray(packSizes);
      if (parsedPackSizes === null) {
        return res.status(400).json({
          success: false,
          message: 'packSizes must be an array of strings or a comma-separated string.',
        });
      }
      product.packSizes = parsedPackSizes;
    }

    if (image !== undefined) {
      product.image = image ? String(image).trim() : '';
    }

    if (availabilityStatus !== undefined) {
      const normalizedStatus = normalizeAvailabilityStatus(availabilityStatus);
      if (!normalizedStatus) {
        return res.status(400).json({
          success: false,
          message: 'Invalid availabilityStatus. Allowed values are IN_STOCK, AVAILABLE_ON_REQUEST, and OUT_OF_STOCK.',
        });
      }
      product.availabilityStatus = normalizedStatus;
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
