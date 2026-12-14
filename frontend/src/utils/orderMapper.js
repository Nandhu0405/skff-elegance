export const ORDER_STATUSES = {
  PENDING: 'PENDING',
  CONFIRMED: 'CONFIRMED',
  PROCESSING: 'PROCESSING',
  SHIPPED: 'SHIPPED',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
};

export const ORDER_STATUS_LIST = [
  ORDER_STATUSES.PENDING,
  ORDER_STATUSES.CONFIRMED,
  ORDER_STATUSES.PROCESSING,
  ORDER_STATUSES.SHIPPED,
  ORDER_STATUSES.DELIVERED,
  ORDER_STATUSES.CANCELLED,
];

export const ALLOWED_ORDER_TRANSITIONS = {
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

export const ORDER_STATUS_BADGE_CLASSES = {
  [ORDER_STATUSES.PENDING]: 'bg-amber-100 text-amber-900 border border-amber-300',
  [ORDER_STATUSES.CONFIRMED]: 'bg-emerald-100 text-emerald-900 border border-emerald-300',
  [ORDER_STATUSES.PROCESSING]: 'bg-purple-100 text-purple-900 border border-purple-300',
  [ORDER_STATUSES.SHIPPED]: 'bg-blue-100 text-blue-900 border border-blue-300',
  [ORDER_STATUSES.DELIVERED]: 'bg-emerald-600 text-white border border-emerald-700',
  [ORDER_STATUSES.CANCELLED]: 'bg-rose-100 text-rose-900 border border-rose-300',
};

export function getOrderStatusBadgeClass(status) {
  return ORDER_STATUS_BADGE_CLASSES[status] || 'bg-gray-100 text-gray-800 border border-gray-200';
}

export function mapOrderItem(item) {
  if (!item || typeof item !== 'object') return null;
  const productId = String(item.product?._id || item.product?.id || item.product || item.productId || '');
  const quantity = typeof item.quantity === 'number' ? item.quantity : Number(item.quantity || 0);
  const unitPrice = typeof item.unitPrice === 'number' ? item.unitPrice : Number(item.price || 0);
  const lineTotal =
    typeof item.lineTotal === 'number' ? item.lineTotal : Number((unitPrice * quantity).toFixed(2));
  const productName = item.productName || item.name || '';

  return {
    productId,
    product: productId,
    productName,
    name: productName,
    sku: item.sku || '',
    packSize: item.packSize || '',
    quantity,
    unitPrice,
    price: unitPrice,
    lineTotal,
  };
}

export function mapStatusHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const actorObj = entry.changedBy && typeof entry.changedBy === 'object' ? entry.changedBy : null;
  return {
    status: entry.status || '',
    note: entry.note || '',
    changedBy: actorObj ? String(actorObj._id || actorObj.id || '') : String(entry.changedBy || ''),
    changedByName: actorObj?.name || actorObj?.username || actorObj?.email || entry.changedByRole || 'System',
    changedByRole: entry.changedByRole || actorObj?.role || '',
    changedAt: entry.changedAt || null,
  };
}

export function mapTrackingInfo(rawTracking) {
  const tr = rawTracking && typeof rawTracking === 'object' ? rawTracking : {};
  return {
    carrier: tr.carrier || '',
    trackingNumber: tr.trackingNumber || '',
    trackingUrl: tr.trackingUrl || '',
    estimatedDeliveryDate: tr.estimatedDeliveryDate || null,
    shippedAt: tr.shippedAt || null,
    deliveredAt: tr.deliveredAt || null,
  };
}

/**
 * Normalizes a backend Order document into a consistent frontend order shape.
 */
export function mapBackendOrder(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const id = String(raw.id || raw._id || '');
  const createdByObj = raw.createdBy && typeof raw.createdBy === 'object' ? raw.createdBy : null;
  const createdById = createdByObj
    ? String(createdByObj._id || createdByObj.id || '')
    : String(raw.createdBy || '');
  const items = Array.isArray(raw.items) ? raw.items.map(mapOrderItem).filter(Boolean) : [];
  const statusHistory = Array.isArray(raw.statusHistory)
    ? raw.statusHistory.map(mapStatusHistoryEntry).filter(Boolean)
    : [];

  return {
    id,
    _id: String(raw._id || id),
    orderNumber: raw.orderNumber || id,
    date: raw.createdAt ? String(raw.createdAt).slice(0, 10) : '',
    createdAt: raw.createdAt || null,
    updatedAt: raw.updatedAt || null,
    confirmedAt: raw.confirmedAt || null,
    cancelledAt: raw.cancelledAt || null,
    customerName: raw.customerName || '',
    customerEmail: raw.customerEmail || '',
    email: raw.customerEmail || '',
    customerPhone: raw.customerPhone || '',
    phone: raw.customerPhone || '',
    deliveryAddress: raw.deliveryAddress || '',
    shippingAddress: raw.deliveryAddress || '',
    items,
    subtotal: typeof raw.subtotal === 'number' ? raw.subtotal : 0,
    totalAmount: typeof raw.totalAmount === 'number' ? raw.totalAmount : 0,
    status: raw.status || ORDER_STATUSES.PENDING,
    stockDeducted: Boolean(raw.stockDeducted),
    stockRestored: Boolean(raw.stockRestored),
    notes: raw.notes || '',
    clientNotes: raw.notes || '',
    createdById,
    createdByRole: raw.createdByRole || createdByObj?.role || '',
    createdByName:
      createdByObj?.name || createdByObj?.username || createdByObj?.email || raw.createdByRole || 'Portal User',
    statusHistory,
    tracking: mapTrackingInfo(raw.tracking),
  };
}

/**
 * Normalizes a GET /api/orders/:id/tracking payload.
 */
export function mapBackendTracking(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    orderId: String(raw.orderId || raw._id || raw.id || ''),
    orderNumber: raw.orderNumber || '',
    status: raw.status || ORDER_STATUSES.PENDING,
    confirmedAt: raw.confirmedAt || null,
    cancelledAt: raw.cancelledAt || null,
    tracking: mapTrackingInfo(raw.tracking),
    statusHistory: Array.isArray(raw.statusHistory)
      ? raw.statusHistory.map(mapStatusHistoryEntry).filter(Boolean)
      : [],
    createdAt: raw.createdAt || null,
    updatedAt: raw.updatedAt || null,
  };
}

/**
 * Builds the exact payload expected by POST /api/orders.
 * Intentionally omits unitPrice, price, lineTotal, subtotal, and totalAmount
 * so only the backend calculates authoritative prices and totals.
 */
export function toBackendCreateOrderPayload({
  customerName,
  customerEmail,
  customerPhone,
  deliveryAddress,
  items,
  notes,
}) {
  const sanitizedItems = (Array.isArray(items) ? items : []).map((item) => {
    const entry = {
      productId: String(item.productId || item.id || item._id || '').trim(),
      quantity: Number(item.quantity),
    };
    const packSize = item.packSize ? String(item.packSize).trim() : '';
    if (packSize) {
      entry.packSize = packSize;
    }
    return entry;
  });

  const payload = {
    customerName: String(customerName || '').trim(),
    customerEmail: String(customerEmail || '').trim(),
    customerPhone: String(customerPhone || '').trim(),
    deliveryAddress: String(deliveryAddress || '').trim(),
    items: sanitizedItems,
  };

  if (notes !== undefined && notes !== null && String(notes).trim()) {
    payload.notes = String(notes).trim();
  }

  return payload;
}
