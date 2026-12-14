export const QUOTATION_STATUSES = {
  NEW: 'NEW',
  UNDER_REVIEW: 'UNDER_REVIEW',
  QUOTED: 'QUOTED',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
};

export const QUOTATION_STATUS_LIST = [
  QUOTATION_STATUSES.NEW,
  QUOTATION_STATUSES.UNDER_REVIEW,
  QUOTATION_STATUSES.QUOTED,
  QUOTATION_STATUSES.ACCEPTED,
  QUOTATION_STATUSES.REJECTED,
];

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

export const SAMPLE_REQUEST_STATUSES = {
  NEW: 'NEW',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  DISPATCHED: 'DISPATCHED',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
};

export const SAMPLE_REQUEST_STATUS_LIST = [
  SAMPLE_REQUEST_STATUSES.NEW,
  SAMPLE_REQUEST_STATUSES.UNDER_REVIEW,
  SAMPLE_REQUEST_STATUSES.APPROVED,
  SAMPLE_REQUEST_STATUSES.REJECTED,
  SAMPLE_REQUEST_STATUSES.DISPATCHED,
  SAMPLE_REQUEST_STATUSES.DELIVERED,
  SAMPLE_REQUEST_STATUSES.CANCELLED,
];

export const ALLOWED_SAMPLE_ADMIN_TRANSITIONS = {
  [SAMPLE_REQUEST_STATUSES.NEW]: [SAMPLE_REQUEST_STATUSES.UNDER_REVIEW],
  [SAMPLE_REQUEST_STATUSES.UNDER_REVIEW]: [
    SAMPLE_REQUEST_STATUSES.APPROVED,
    SAMPLE_REQUEST_STATUSES.REJECTED,
  ],
  [SAMPLE_REQUEST_STATUSES.APPROVED]: [SAMPLE_REQUEST_STATUSES.DISPATCHED],
  [SAMPLE_REQUEST_STATUSES.DISPATCHED]: [SAMPLE_REQUEST_STATUSES.DELIVERED],
  [SAMPLE_REQUEST_STATUSES.REJECTED]: [],
  [SAMPLE_REQUEST_STATUSES.DELIVERED]: [],
  [SAMPLE_REQUEST_STATUSES.CANCELLED]: [],
};

const QUOTATION_BADGE_CLASSES = {
  [QUOTATION_STATUSES.NEW]: 'bg-amber-100 text-amber-900 border border-amber-300',
  [QUOTATION_STATUSES.UNDER_REVIEW]: 'bg-blue-100 text-blue-900 border border-blue-300',
  [QUOTATION_STATUSES.QUOTED]: 'bg-purple-100 text-purple-900 border border-purple-300',
  [QUOTATION_STATUSES.ACCEPTED]: 'bg-emerald-600 text-white border border-emerald-700',
  [QUOTATION_STATUSES.REJECTED]: 'bg-rose-100 text-rose-900 border border-rose-300',
};

const SAMPLE_BADGE_CLASSES = {
  [SAMPLE_REQUEST_STATUSES.NEW]: 'bg-amber-100 text-amber-900 border border-amber-300',
  [SAMPLE_REQUEST_STATUSES.UNDER_REVIEW]: 'bg-blue-100 text-blue-900 border border-blue-300',
  [SAMPLE_REQUEST_STATUSES.APPROVED]: 'bg-emerald-100 text-emerald-900 border border-emerald-300',
  [SAMPLE_REQUEST_STATUSES.DISPATCHED]: 'bg-indigo-100 text-indigo-900 border border-indigo-300',
  [SAMPLE_REQUEST_STATUSES.DELIVERED]: 'bg-emerald-600 text-white border border-emerald-700',
  [SAMPLE_REQUEST_STATUSES.REJECTED]: 'bg-rose-100 text-rose-900 border border-rose-300',
  [SAMPLE_REQUEST_STATUSES.CANCELLED]: 'bg-gray-200 text-gray-700 border border-gray-300',
};

export function getQuotationStatusBadgeClass(status) {
  return QUOTATION_BADGE_CLASSES[status] || 'bg-gray-100 text-gray-800 border border-gray-200';
}

export function getSampleStatusBadgeClass(status) {
  return SAMPLE_BADGE_CLASSES[status] || 'bg-gray-100 text-gray-800 border border-gray-200';
}

export function mapQuotationItem(item) {
  if (!item || typeof item !== 'object') return null;
  const productId = String(item.product?._id || item.product?.id || item.product || item.productId || '');
  const productName = item.productName || item.name || '';
  return {
    productId,
    product: productId,
    productName,
    name: productName,
    sku: item.sku || '',
    quantity: Number(item.quantity || 0),
    packSize: item.packSize || '',
    unitPrice: typeof item.unitPrice === 'number' ? item.unitPrice : null,
    lineTotal: typeof item.lineTotal === 'number' ? item.lineTotal : null,
  };
}

export function mapBackendQuotation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || raw._id || '');
  const reqByObj = raw.requestedBy && typeof raw.requestedBy === 'object' ? raw.requestedBy : null;
  const revByObj = raw.reviewedBy && typeof raw.reviewedBy === 'object' ? raw.reviewedBy : null;
  const items = Array.isArray(raw.items) ? raw.items.map(mapQuotationItem).filter(Boolean) : [];

  return {
    id,
    _id: String(raw._id || id),
    quotationNumber: raw.quotationNumber || id,
    date: raw.createdAt ? String(raw.createdAt).slice(0, 10) : '',
    createdAt: raw.createdAt || null,
    updatedAt: raw.updatedAt || null,
    quotedAt: raw.quotedAt || null,
    requestedById: reqByObj ? String(reqByObj._id || reqByObj.id || '') : String(raw.requestedBy || ''),
    requestedByRole: raw.requestedByRole || reqByObj?.role || '',
    requestedByName:
      reqByObj?.name || reqByObj?.username || reqByObj?.email || raw.requestedByRole || 'Portal User',
    reviewedById: revByObj ? String(revByObj._id || revByObj.id || '') : raw.reviewedBy ? String(raw.reviewedBy) : null,
    reviewedByName: revByObj?.name || revByObj?.username || revByObj?.email || '',
    customerName: raw.customerName || '',
    customerEmail: raw.customerEmail || '',
    email: raw.customerEmail || '',
    customerPhone: raw.customerPhone || '',
    phone: raw.customerPhone || '',
    companyName: raw.companyName || '',
    deliveryAddress: raw.deliveryAddress || '',
    items,
    subtotal: typeof raw.subtotal === 'number' ? raw.subtotal : null,
    totalAmount: typeof raw.totalAmount === 'number' ? raw.totalAmount : null,
    notes: raw.notes || '',
    message: raw.notes || '',
    adminNotes: raw.adminNotes || '',
    status: raw.status || QUOTATION_STATUSES.NEW,
  };
}

export function mapSampleItem(item) {
  if (!item || typeof item !== 'object') return null;
  const productId = String(item.product?._id || item.product?.id || item.product || item.productId || '');
  const productName = item.productName || item.name || '';
  return {
    productId,
    product: productId,
    productName,
    name: productName,
    sku: item.sku || '',
    packSize: item.packSize || '',
    quantity: Number(item.quantity || 0),
    notes: item.notes || '',
  };
}

export function mapBackendSampleRequest(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || raw._id || '');
  const reqByObj = raw.requestedBy && typeof raw.requestedBy === 'object' ? raw.requestedBy : null;
  const revByObj = raw.reviewedBy && typeof raw.reviewedBy === 'object' ? raw.reviewedBy : null;
  const items = Array.isArray(raw.items) ? raw.items.map(mapSampleItem).filter(Boolean) : [];

  return {
    id,
    _id: String(raw._id || id),
    sampleRequestNumber: raw.sampleRequestNumber || id,
    date: raw.createdAt ? String(raw.createdAt).slice(0, 10) : '',
    createdAt: raw.createdAt || null,
    updatedAt: raw.updatedAt || null,
    reviewedAt: raw.reviewedAt || null,
    requestedById: reqByObj ? String(reqByObj._id || reqByObj.id || '') : String(raw.requestedBy || ''),
    requestedByRole: raw.requestedByRole || reqByObj?.role || '',
    requestedByName:
      reqByObj?.name || reqByObj?.username || reqByObj?.email || raw.requestedByRole || 'Portal User',
    reviewedById: revByObj ? String(revByObj._id || revByObj.id || '') : raw.reviewedBy ? String(raw.reviewedBy) : null,
    reviewedByName: revByObj?.name || revByObj?.username || revByObj?.email || '',
    customerName: raw.customerName || '',
    customerEmail: raw.customerEmail || '',
    email: raw.customerEmail || '',
    customerPhone: raw.customerPhone || '',
    phone: raw.customerPhone || '',
    companyName: raw.companyName || '',
    deliveryAddress: raw.deliveryAddress || '',
    items,
    requestNotes: raw.requestNotes || '',
    notes: raw.requestNotes || '',
    adminNotes: raw.adminNotes || '',
    status: raw.status || SAMPLE_REQUEST_STATUSES.NEW,
  };
}

export function toBackendCreateQuotationPayload({
  customerName,
  customerEmail,
  customerPhone,
  companyName,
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

  if (companyName !== undefined && companyName !== null && String(companyName).trim()) {
    payload.companyName = String(companyName).trim();
  }
  if (notes !== undefined && notes !== null && String(notes).trim()) {
    payload.notes = String(notes).trim();
  }

  return payload;
}

export function toBackendCreateSamplePayload({
  customerName,
  customerEmail,
  customerPhone,
  companyName,
  deliveryAddress,
  items,
  requestNotes,
}) {
  const sanitizedItems = (Array.isArray(items) ? items : []).map((item) => {
    const entry = {
      productId: String(item.productId || item.id || item._id || '').trim(),
      packSize: String(item.packSize || '').trim(),
      quantity: Number(item.quantity),
    };
    if (item.notes !== undefined && item.notes !== null && String(item.notes).trim()) {
      entry.notes = String(item.notes).trim();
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

  if (companyName !== undefined && companyName !== null && String(companyName).trim()) {
    payload.companyName = String(companyName).trim();
  }
  if (requestNotes !== undefined && requestNotes !== null && String(requestNotes).trim()) {
    payload.requestNotes = String(requestNotes).trim();
  }

  return payload;
}
