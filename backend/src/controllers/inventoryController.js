import mongoose from 'mongoose';
import Product, {
  normalizeCategory,
  normalizeAvailabilityStatus,
  reconcileStockAndAvailability,
} from '../models/Product.js';
import { parsePaginationParams, buildPaginationMeta } from '../utils/pagination.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatInventoryItem(product) {
  return {
    id: product._id,
    productName: product.productName,
    sku: product.sku,
    productCode: product.sku,
    category: product.category,
    availabilityStatus: product.availabilityStatus,
    stockQuantity: product.stockQuantity ?? 0,
    packSizes: product.packSizes || [],
    isActive: product.isActive,
    updatedAt: product.updatedAt,
  };
}

function parseNonNegativeNumber(value) {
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
  return num;
}

/**
 * GET /api/inventory
 * Admin & Sales Executive: View inventory for all products (supports optional search/category/status filters).
 */
export async function getAllInventory(req, res) {
  try {
    const pagination = parsePaginationParams(req.query);
    if (pagination.error) {
      return res.status(400).json({ success: false, message: pagination.error });
    }

    const { search, q, category, availabilityStatus } = req.query || {};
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
          message: 'Invalid availabilityStatus filter. Allowed values are IN_STOCK, AVAILABLE_ON_REQUEST, and OUT_OF_STOCK.',
        });
      }
      filter.availabilityStatus = normalizedStatus;
    }

    const [totalRecords, products] = await Promise.all([
      Product.countDocuments(filter),
      Product.find(filter)
        .sort({ updatedAt: -1, _id: -1 })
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
      inventory: products.map(formatInventoryItem),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve inventory.',
    });
  }
}

/**
 * GET /api/inventory/:productId
 * Admin & Sales Executive: View inventory details for a single product.
 */
export async function getProductInventory(req, res) {
  try {
    const { productId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid product ID format.',
      });
    }

    const product = await Product.findById(productId);
    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    return res.status(200).json({
      success: true,
      inventory: formatInventoryItem(product),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve product inventory.',
    });
  }
}

/**
 * PUT / PATCH /api/inventory/:productId
 * Admin-only: Update availabilityStatus and/or stockQuantity for a product.
 */
export async function updateProductInventory(req, res) {
  try {
    const { productId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid product ID format.',
      });
    }

    const { availabilityStatus, stockQuantity, availableStock, quantity } = req.body || {};
    const rawStockQuantity = stockQuantity ?? availableStock ?? quantity;

    const hasStatus = availabilityStatus !== undefined;
    const hasStock = rawStockQuantity !== undefined;

    if (!hasStatus && !hasStock) {
      return res.status(400).json({
        success: false,
        message: 'Provide availabilityStatus and/or stockQuantity to update inventory.',
      });
    }

    const product = await Product.findById(productId);
    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    let nextStatus = product.availabilityStatus;
    if (hasStatus) {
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
    if (hasStock) {
      const parsedQuantity = parseNonNegativeNumber(rawStockQuantity);
      if (parsedQuantity === null) {
        return res.status(400).json({
          success: false,
          message: 'stockQuantity must be a non-negative number.',
        });
      }
      nextStock = parsedQuantity;
    }

    const reconciled = reconcileStockAndAvailability({
      stockQuantity: nextStock,
      availabilityStatus: nextStatus,
      currentStatus: product.availabilityStatus,
      hasExplicitStatus: hasStatus,
    });
    if (reconciled.error) {
      return res.status(400).json({ success: false, message: reconciled.error });
    }

    product.stockQuantity = reconciled.stockQuantity;
    product.availabilityStatus = reconciled.availabilityStatus;

    await product.save();

    return res.status(200).json({
      success: true,
      message: 'Inventory updated successfully.',
      inventory: formatInventoryItem(product),
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid inventory update data.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to update inventory.',
    });
  }
}
