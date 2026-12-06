import mongoose from 'mongoose';
import Wishlist from '../models/Wishlist.js';
import Product from '../models/Product.js';

const PRODUCT_POPULATE_FIELDS =
  'productName sku category description image availabilityStatus stockQuantity packSizes isActive';

/**
 * POST /api/wishlist
 * Sales Executive & Admin: Add an active product to the authenticated user's own wishlist.
 */
export async function addToWishlist(req, res) {
  try {
    const body = req.body || {};
    const rawProductId = body.productId ?? body.product;

    if (!rawProductId || !mongoose.Types.ObjectId.isValid(String(rawProductId))) {
      return res.status(400).json({
        success: false,
        message: 'A valid productId is required.',
      });
    }

    const productId = String(rawProductId);
    const product = await Product.findById(productId);
    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    if (product.isActive === false) {
      return res.status(400).json({
        success: false,
        message: `Product "${product.productName}" (${product.sku}) is inactive and cannot be added to wishlist.`,
      });
    }

    let wishlist = await Wishlist.findOne({ user: req.user._id });

    if (!wishlist) {
      wishlist = await Wishlist.create({
        user: req.user._id,
        items: [{ product: product._id, addedAt: new Date() }],
      });
    } else {
      const alreadyExists = wishlist.items.some(
        (item) => item.product.toString() === product._id.toString()
      );
      if (alreadyExists) {
        return res.status(409).json({
          success: false,
          message: 'Product is already in your wishlist.',
        });
      }

      wishlist.items.push({ product: product._id, addedAt: new Date() });
      await wishlist.save();
    }

    await wishlist.populate('items.product', PRODUCT_POPULATE_FIELDS);

    return res.status(201).json({
      success: true,
      message: 'Product added to wishlist.',
      count: wishlist.items.length,
      wishlist,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const firstMsg = Object.values(error.errors)[0]?.message || 'Invalid wishlist data.';
      return res.status(400).json({ success: false, message: firstMsg });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to add product to wishlist.',
    });
  }
}

/**
 * GET /api/wishlist
 * Sales Executive & Admin: Retrieve the authenticated user's own wishlist.
 */
export async function getMyWishlist(req, res) {
  try {
    const wishlist = await Wishlist.findOne({ user: req.user._id }).populate(
      'items.product',
      PRODUCT_POPULATE_FIELDS
    );

    if (!wishlist) {
      return res.status(200).json({
        success: true,
        count: 0,
        wishlist: {
          user: req.user._id,
          items: [],
        },
      });
    }

    return res.status(200).json({
      success: true,
      count: wishlist.items.length,
      wishlist,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve wishlist.',
    });
  }
}

/**
 * DELETE /api/wishlist/:productId
 * Sales Executive & Admin: Remove a product from the authenticated user's own wishlist.
 */
export async function removeFromWishlist(req, res) {
  try {
    const { productId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid product ID format.',
      });
    }

    const wishlist = await Wishlist.findOne({ user: req.user._id });
    if (!wishlist) {
      return res.status(404).json({
        success: false,
        message: 'Product not found in your wishlist.',
      });
    }

    const initialLength = wishlist.items.length;
    wishlist.items = wishlist.items.filter(
      (item) => item.product.toString() !== productId
    );

    if (wishlist.items.length === initialLength) {
      return res.status(404).json({
        success: false,
        message: 'Product not found in your wishlist.',
      });
    }

    await wishlist.save();
    await wishlist.populate('items.product', PRODUCT_POPULATE_FIELDS);

    return res.status(200).json({
      success: true,
      message: 'Product removed from wishlist.',
      count: wishlist.items.length,
      wishlist,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Failed to remove product from wishlist.',
    });
  }
}
