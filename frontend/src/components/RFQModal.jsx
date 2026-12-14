import React, { useState, useEffect } from 'react';
import { useApp, isMongoObjectId } from '../context/AppContext';
import {
  X,
  Sparkles,
  FlaskConical,
  Building2,
  User,
  Mail,
  Phone,
  MapPin,
  Package,
  AlertCircle,
  Lock,
  Loader2,
} from 'lucide-react';

export default function RFQModal() {
  const {
    rfqModal,
    closeRFQModal,
    submitQuoteRequest,
    submitSampleRequest,
    products,
    auth,
    user,
    navigateTo,
  } = useApp();

  const [requestType, setRequestType] = useState('QUOTE'); // 'QUOTE' | 'SAMPLE'
  const [selectedProductId, setSelectedProductId] = useState('');
  const [formData, setFormData] = useState({
    customerName: '',
    companyName: '',
    customerEmail: '',
    customerPhone: '',
    deliveryAddress: '',
    packSize: '100g Sample Bottle',
    quantity: 1,
    notes: '',
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    if (!rfqModal.isOpen) return;
    setSubmitError('');
    const initialMode = rfqModal.mode === 'SAMPLE' ? 'SAMPLE' : 'QUOTE';
    setRequestType(initialMode);

    const preset = rfqModal.presetProduct;
    const presetValidId = preset && isMongoObjectId(String(preset.id || preset._id || ''))
      ? String(preset.id || preset._id)
      : '';
    const firstCatalogId = !presetValidId && products.length > 0 ? String(products[0].id) : '';
    const chosenId = presetValidId || firstCatalogId;
    setSelectedProductId(chosenId);

    const defaultAddr = user?.savedAddresses?.[0]
      ? [
          user.savedAddresses[0].address,
          user.savedAddresses[0].city,
          user.savedAddresses[0].state,
          user.savedAddresses[0].postalCode,
          user.savedAddresses[0].country,
        ]
          .filter(Boolean)
          .join(', ')
      : '';

    const defaultPackSize =
      preset?.packSizes?.length > 0
        ? preset.packSizes[0]
        : initialMode === 'SAMPLE'
        ? '100g Evaluation Sample'
        : '5 kg Canister';

    setFormData({
      customerName: auth?.currentUser?.name || user?.name || '',
      companyName: user?.companyName || '',
      customerEmail: auth?.currentUser?.email || user?.email || '',
      customerPhone: user?.phone || '',
      deliveryAddress: defaultAddr,
      packSize: defaultPackSize,
      quantity: 1,
      notes: '',
    });
  }, [rfqModal.isOpen, rfqModal.presetProduct, rfqModal.mode]);

  if (!rfqModal.isOpen) return null;

  const isAuthenticated = Boolean(auth?.role);
  const presetProduct =
    rfqModal.presetProduct && isMongoObjectId(String(rfqModal.presetProduct.id || rfqModal.presetProduct._id || ''))
      ? rfqModal.presetProduct
      : null;
  const activeProduct =
    presetProduct || products.find((p) => String(p.id) === String(selectedProductId)) || null;

  const handleProductChange = (nextId) => {
    setSelectedProductId(nextId);
    const chosen = products.find((p) => String(p.id) === String(nextId));
    if (chosen?.packSizes?.length && requestType === 'QUOTE') {
      setFormData((prev) => ({ ...prev, packSize: chosen.packSizes[0] }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError('');

    const productId = String(activeProduct?.id || activeProduct?._id || selectedProductId || '');
    if (!isMongoObjectId(productId)) {
      setSubmitError('Please select a valid active catalog product.');
      return;
    }

    const qty = Number(formData.quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      setSubmitError('Quantity must be a whole number of at least 1.');
      return;
    }

    if (!formData.deliveryAddress.trim()) {
      setSubmitError('Delivery address is required.');
      return;
    }

    if (requestType === 'SAMPLE' && !formData.packSize.trim()) {
      setSubmitError('Pack size is required for a sample request.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result =
        requestType === 'SAMPLE'
          ? await submitSampleRequest({
              customerName: formData.customerName,
              companyName: formData.companyName,
              customerEmail: formData.customerEmail,
              customerPhone: formData.customerPhone,
              deliveryAddress: formData.deliveryAddress,
              items: [
                {
                  productId,
                  packSize: formData.packSize.trim(),
                  quantity: qty,
                  notes: formData.notes,
                },
              ],
              requestNotes: formData.notes,
            })
          : await submitQuoteRequest({
              customerName: formData.customerName,
              companyName: formData.companyName,
              customerEmail: formData.customerEmail,
              customerPhone: formData.customerPhone,
              deliveryAddress: formData.deliveryAddress,
              items: [
                {
                  productId,
                  packSize: formData.packSize.trim(),
                  quantity: qty,
                },
              ],
              notes: formData.notes,
            });

      if (!result?.success) {
        setSubmitError(result?.message || 'Submission failed. Please verify your details.');
        return;
      }

      closeRFQModal();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fadeIn">
      <div className="bg-white border border-[#F0E1E4] w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="bg-gradient-to-r from-[#D92550] via-[#C11B43] to-[#8C1030] text-white p-6 relative">
          <button
            type="button"
            onClick={closeRFQModal}
            className="absolute top-5 right-5 text-white/80 hover:text-white p-1 rounded-full hover:bg-white/20 transition-colors"
          >
            <X className="w-6 h-6" />
          </button>

          <div className="flex items-center gap-2">
            <span className="bg-white/20 text-amber-200 text-[10px] font-bold tracking-wider uppercase px-2.5 py-0.5 rounded-full flex items-center gap-1">
              {requestType === 'SAMPLE' ? (
                <>
                  <FlaskConical className="w-3 h-3" /> R&D Sample Evaluation
                </>
              ) : (
                <>
                  <Sparkles className="w-3 h-3" /> B2B Price Quotation (RFQ)
                </>
              )}
            </span>
          </div>

          <h2 className="font-serif-skff text-2xl md:text-3xl font-bold mt-2">
            {requestType === 'SAMPLE' ? 'Request a Product Sample' : 'Request a Price Quote (RFQ)'}
          </h2>
          <p className="text-xs text-white/80 mt-1">
            Submit directly to the SKFF commercial & R&D desk for review and tracking.
          </p>
        </div>

        {/* Modal Body Form */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          {/* Request Type Switcher */}
          <div className="grid grid-cols-2 gap-2 bg-[#FAF7F5] p-1 rounded-2xl border border-gray-200 text-xs">
            <button
              type="button"
              onClick={() => {
                setRequestType('QUOTE');
                setSubmitError('');
              }}
              className={`py-2 px-3 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-colors ${
                requestType === 'QUOTE'
                  ? 'bg-[#D92550] text-white shadow-xs'
                  : 'text-[#555A6E] hover:text-[#1F2421]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Quotation (RFQ)
            </button>
            <button
              type="button"
              onClick={() => {
                setRequestType('SAMPLE');
                setSubmitError('');
                if (!formData.packSize) {
                  setFormData((prev) => ({ ...prev, packSize: '100g Evaluation Sample' }));
                }
              }}
              className={`py-2 px-3 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-colors ${
                requestType === 'SAMPLE'
                  ? 'bg-[#D92550] text-white shadow-xs'
                  : 'text-[#555A6E] hover:text-[#1F2421]'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5" /> Sample Request
            </button>
          </div>

          {!isAuthenticated && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
              <div className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold block">Portal Sign-In Required</span>
                  <span className="text-amber-800">
                    Sign in via Portal Login (Admin or Sales Executive) to submit quotations or sample requests.
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  closeRFQModal();
                  navigateTo('login');
                }}
                className="bg-amber-700 hover:bg-amber-800 text-white px-4 py-2 rounded-xl font-bold text-xs shrink-0"
              >
                Go to Portal Login
              </button>
            </div>
          )}

          {/* Product Selection */}
          {presetProduct ? (
            <div className="bg-[#FDF2F4] border border-[#F9D5E1] p-3 rounded-2xl flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase text-[#D92550] tracking-wider">Target Product</span>
                <h4 className="font-bold text-sm text-[#1F2421]">{presetProduct.name}</h4>
                <p className="text-xs text-[#8A90A3]">SKU: {presetProduct.sku}</p>
              </div>
              <Package className="w-8 h-8 text-[#D92550]/40" />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold text-[#2D3142] mb-1">
                Select Catalog Product <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={selectedProductId}
                onChange={(e) => handleProductChange(e.target.value)}
                className="w-full text-xs px-3 py-2.5 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
              >
                <option value="">-- Choose an active SKFF product --</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Full Name */}
            <div>
              <label className="block text-xs font-bold text-[#2D3142] mb-1">
                Customer Name <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  required
                  value={formData.customerName}
                  onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                  placeholder="e.g. Dr. Rajesh Sharma"
                  className="w-full text-xs pl-9 pr-3 py-2 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
                />
              </div>
            </div>

            {/* Company Name */}
            <div>
              <label className="block text-xs font-bold text-[#2D3142] mb-1">
                Company Name
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={formData.companyName}
                  onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                  placeholder="e.g. Horizon Beverages Pvt Ltd"
                  className="w-full text-xs pl-9 pr-3 py-2 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
                />
              </div>
            </div>

            {/* Email */}
            <div>
              <label className="block text-xs font-bold text-[#2D3142] mb-1">
                Customer Email <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="email"
                  required
                  value={formData.customerEmail}
                  onChange={(e) => setFormData({ ...formData, customerEmail: e.target.value })}
                  placeholder="e.g. buyer@company.com"
                  className="w-full text-xs pl-9 pr-3 py-2 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
                />
              </div>
            </div>

            {/* Phone */}
            <div>
              <label className="block text-xs font-bold text-[#2D3142] mb-1">
                Customer Phone <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="tel"
                  required
                  value={formData.customerPhone}
                  onChange={(e) => setFormData({ ...formData, customerPhone: e.target.value })}
                  placeholder="+91 98765 43210"
                  className="w-full text-xs pl-9 pr-3 py-2 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
                />
              </div>
            </div>

            {/* Pack Size */}
            <div>
              <label className="block text-xs font-bold text-[#2D3142] mb-1">
                Pack Size {requestType === 'SAMPLE' && <span className="text-red-500">*</span>}
              </label>
              <input
                type="text"
                required={requestType === 'SAMPLE'}
                value={formData.packSize}
                onChange={(e) => setFormData({ ...formData, packSize: e.target.value })}
                placeholder={requestType === 'SAMPLE' ? 'e.g. 100g Sample Bottle' : 'e.g. 25 kg Drum'}
                className="w-full text-xs px-3 py-2 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
              />
            </div>

            {/* Quantity */}
            <div>
              <label className="block text-xs font-bold text-[#2D3142] mb-1">
                Quantity <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min="1"
                step="1"
                required
                value={formData.quantity}
                onChange={(e) => setFormData({ ...formData, quantity: e.target.value })}
                className="w-full text-xs px-3 py-2 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
              />
            </div>
          </div>

          {/* Delivery Address (Required by Backend) */}
          <div>
            <label className="block text-xs font-bold text-[#2D3142] mb-1">
              Delivery Address <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="text"
                required
                value={formData.deliveryAddress}
                onChange={(e) => setFormData({ ...formData, deliveryAddress: e.target.value })}
                placeholder="Complete facility / laboratory shipping address"
                className="w-full text-xs pl-9 pr-3 py-2 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
              />
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-bold text-[#2D3142] mb-1">
              {requestType === 'SAMPLE' ? 'Evaluation Notes (Optional)' : 'Requirements / Notes (Optional)'}
            </label>
            <textarea
              rows={3}
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder="Specify target application, dosage, heat tolerance, or trial notes..."
              className="w-full text-xs p-3 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
            />
          </div>

          {submitError && (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 flex items-start gap-2 text-xs text-rose-800">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={closeRFQModal}
              className="px-5 py-2.5 rounded-full text-xs font-semibold text-gray-600 hover:bg-gray-100 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="bg-[#D92550] text-white hover:bg-[#C11B43] px-6 py-2.5 rounded-full text-xs font-bold tracking-wider uppercase transition-all shadow-md shadow-[#D92550]/20 flex items-center gap-2 disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {isSubmitting
                ? 'Submitting...'
                : requestType === 'SAMPLE'
                ? 'Submit Sample Request'
                : 'Submit Quote Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
