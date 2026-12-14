export const AVAILABILITY_LABELS = {
  IN_STOCK: 'In Stock',
  AVAILABLE_ON_REQUEST: 'Available on Request',
  OUT_OF_STOCK: 'Out of Stock',
};

export function mapAvailabilityLabel(status) {
  return AVAILABILITY_LABELS[status] || 'Available on Request';
}

export function mapBackendCategoryToFrontend(category) {
  const cleaned = String(category || '').trim().toLowerCase();
  if (cleaned === 'fragrances' || cleaned === 'fragrance') {
    return 'FRAGRANCES';
  }
  return 'FLAVOURS';
}

export function mapFrontendCategoryToBackend(category) {
  if (!category || String(category).trim().toUpperCase() === 'ALL') {
    return undefined;
  }
  const cleaned = String(category).trim().toLowerCase();
  if (cleaned === 'flavours' || cleaned === 'flavour') {
    return 'Flavours';
  }
  if (cleaned === 'fragrances' || cleaned === 'fragrance') {
    return 'Fragrances';
  }
  return undefined;
}

/**
 * Normalizes a Product document returned by GET /api/products or GET /api/products/:id
 * into the shape expected by SKFF frontend catalog components.
 */
export function mapBackendProduct(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const id = raw.id || raw._id || '';
  const productName = raw.productName || raw.name || '';
  const sku = raw.sku || raw.productCode || '';
  const backendCategory =
    raw.category === 'Fragrances' || String(raw.category).toUpperCase() === 'FRAGRANCES'
      ? 'Fragrances'
      : 'Flavours';
  const frontendCategory = mapBackendCategoryToFrontend(backendCategory);
  const availabilityStatus = raw.availabilityStatus || 'AVAILABLE_ON_REQUEST';
  const stockQuantity = typeof raw.stockQuantity === 'number' ? raw.stockQuantity : 0;
  const hasPrice = typeof raw.price === 'number';
  const price = hasPrice ? raw.price : 0;
  const description = raw.description || '';
  const applications = Array.isArray(raw.applications) ? raw.applications : [];
  const packSizes = Array.isArray(raw.packSizes) ? raw.packSizes : [];

  return {
    id,
    _id: raw._id || id,
    productName,
    name: productName,
    sku,
    productCode: sku,
    category: frontendCategory,
    categoryLabel: backendCategory,
    subcategory: raw.subcategory || backendCategory,
    description,
    shortDescription: description,
    detailedDescription: description,
    applications,
    packSizes,
    image: raw.image || '',
    availabilityStatus,
    availability: mapAvailabilityLabel(availabilityStatus),
    stockQuantity,
    hasPrice,
    price,
    quoteRequired: false,
    isActive: typeof raw.isActive === 'boolean' ? raw.isActive : true,
    createdAt: raw.createdAt || null,
    updatedAt: raw.updatedAt || null,
  };
}

/**
 * Converts the frontend Admin product form state into a backend POST/PUT /api/products payload.
 * Omits blank image strings so optional images are not rejected as empty URLs.
 */
export function toBackendProductPayload(form) {
  const payload = {
    productName: String(form.productName ?? form.name ?? '').trim(),
    sku: String(form.sku ?? form.productCode ?? '').trim().toUpperCase(),
    category: mapFrontendCategoryToBackend(form.category) || 'Flavours',
    description: String(form.description ?? form.shortDescription ?? '').trim(),
    applications: Array.isArray(form.applications)
      ? form.applications
      : String(form.applications || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
    packSizes: Array.isArray(form.packSizes)
      ? form.packSizes
      : String(form.packSizes || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
    price: Number(form.price),
    stockQuantity:
      form.stockQuantity !== undefined && form.stockQuantity !== ''
        ? Number(form.stockQuantity)
        : 0,
    availabilityStatus: form.availabilityStatus || 'AVAILABLE_ON_REQUEST',
  };

  const trimmedImage = String(form.image || '').trim();
  if (trimmedImage) {
    payload.image = trimmedImage;
  }

  return payload;
}
