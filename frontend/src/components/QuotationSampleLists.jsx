import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { formatCurrency } from '../utils/formatCurrency';
import {
  QUOTATION_STATUSES,
  QUOTATION_STATUS_LIST,
  ALLOWED_QUOTATION_TRANSITIONS,
  SAMPLE_REQUEST_STATUSES,
  SAMPLE_REQUEST_STATUS_LIST,
  ALLOWED_SAMPLE_ADMIN_TRANSITIONS,
  getQuotationStatusBadgeClass,
  getSampleStatusBadgeClass,
} from '../utils/quotationSampleMapper';
import {
  Sparkles,
  FlaskConical,
  Eye,
  RefreshCw,
  Loader2,
  AlertCircle,
  Check,
  X,
  Edit3,
  PlusCircle,
} from 'lucide-react';

export function QuotationsSection({ mode = 'USER', accentTheme = 'rose' }) {
  const {
    auth,
    quoteRequests,
    quotationsPagination,
    quotationsLoading,
    quotationsError,
    fetchQuotations,
    fetchQuotationById,
    updateQuoteDetails,
    updateQuoteStatus,
    openRFQModal,
    navigateTo,
  } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [expandedDetailId, setExpandedDetailId] = useState(null);
  const [detailsById, setDetailsById] = useState({});
  const [detailLoadingId, setDetailLoadingId] = useState(null);
  const [actionErrors, setActionErrors] = useState({});
  const [busyId, setBusyId] = useState(null);

  // Admin pricing & review state
  const [pricingQuoteId, setPricingQuoteId] = useState(null);
  const [itemPrices, setItemPrices] = useState({});
  const [quoteAdminNotes, setQuoteAdminNotes] = useState('');
  const [statusSelections, setStatusSelections] = useState({});

  const isAuthenticated = Boolean(auth?.role);
  const isAdmin = mode === 'ADMIN' && auth?.role === 'ADMIN';
  const primaryBtnClass =
    accentTheme === 'amber'
      ? 'bg-amber-700 hover:bg-amber-800 text-white'
      : 'bg-[#D92550] hover:bg-[#C11B43] text-white';

  const handleFilter = async (page = 1, nextStatus = statusFilter, nextSearch = search) => {
    await fetchQuotations({
      page,
      limit: quotationsPagination?.pageSize || 20,
      status: nextStatus,
      search: nextSearch,
    });
  };

  const handleToggleDetails = async (id) => {
    if (expandedDetailId === id) {
      setExpandedDetailId(null);
      return;
    }
    setExpandedDetailId(id);
    setDetailLoadingId(id);
    setActionErrors((prev) => ({ ...prev, [id]: '' }));
    const res = await fetchQuotationById(id);
    if (res.success && res.quotation) {
      setDetailsById((prev) => ({ ...prev, [id]: res.quotation }));
    } else {
      setActionErrors((prev) => ({ ...prev, [id]: res.message || 'Unable to load quotation details.' }));
    }
    setDetailLoadingId(null);
  };

  const handleOpenPricing = (q) => {
    if (pricingQuoteId === q.id) {
      setPricingQuoteId(null);
      return;
    }
    const priceMap = {};
    (q.items || []).forEach((item, idx) => {
      priceMap[`${item.productId}-${idx}`] =
        typeof item.unitPrice === 'number' ? String(item.unitPrice) : '';
    });
    setItemPrices(priceMap);
    setQuoteAdminNotes(q.adminNotes || '');
    setActionErrors((prev) => ({ ...prev, [q.id]: '' }));
    setPricingQuoteId(q.id);
  };

  const handleSubmitPricing = async (e, q, targetStatus = null) => {
    e.preventDefault();
    setActionErrors((prev) => ({ ...prev, [q.id]: '' }));

    const pricedItems = [];
    for (let idx = 0; idx < (q.items || []).length; idx += 1) {
      const item = q.items[idx];
      const rawVal = itemPrices[`${item.productId}-${idx}`];
      if (rawVal === '' || rawVal === undefined) {
        setActionErrors((prev) => ({
          ...prev,
          [q.id]: `Enter a valid unit price for ${item.productName || item.sku}.`,
        }));
        return;
      }
      const parsed = Number(rawVal);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setActionErrors((prev) => ({
          ...prev,
          [q.id]: `Unit price for ${item.productName || item.sku} must be >= 0.`,
        }));
        return;
      }
      pricedItems.push({
        productId: item.productId,
        unitPrice: parsed,
      });
    }

    setBusyId(q.id);
    const res = await updateQuoteDetails(q.id, {
      items: pricedItems,
      adminNotes: quoteAdminNotes,
      ...(targetStatus ? { status: targetStatus } : {}),
    });
    setBusyId(null);

    if (!res.success) {
      setActionErrors((prev) => ({ ...prev, [q.id]: res.message || 'Failed to save quotation pricing.' }));
      return;
    }
    setPricingQuoteId(null);
  };

  const handleStatusChange = async (q, nextStatus) => {
    if (!nextStatus || nextStatus === q.status) {
      setActionErrors((prev) => ({ ...prev, [q.id]: 'Choose a valid status transition.' }));
      return;
    }
    setActionErrors((prev) => ({ ...prev, [q.id]: '' }));
    setBusyId(q.id);
    const res = await updateQuoteStatus(q.id, nextStatus);
    setBusyId(null);
    if (!res.success) {
      setActionErrors((prev) => ({ ...prev, [q.id]: res.message || 'Status update failed.' }));
    } else {
      setStatusSelections((prev) => ({ ...prev, [q.id]: '' }));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">
            {isAdmin ? 'RFQs & Quotation Management' : 'My Quote Requests (RFQs)'}
          </h2>
          <p className="text-xs text-[#555A6E] mt-0.5">
            {isAdmin
              ? 'Review B2B quotation requests, assign item pricing, and manage approval workflows.'
              : 'Track your quotation requests, view official quotes, and accept or reject quoted offers.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isAuthenticated && (
            <button
              type="button"
              onClick={() => handleFilter(quotationsPagination?.currentPage || 1)}
              className="bg-[#FAF7F5] border border-gray-200 hover:border-[#D92550] text-[#2D3142] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          )}
          {!isAdmin && (
            <button
              type="button"
              onClick={() => openRFQModal(null, 'QUOTE')}
              className={`${primaryBtnClass} px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5`}
            >
              <PlusCircle className="w-3.5 h-3.5" /> New Quotation Request
            </button>
          )}
        </div>
      </div>

      {isAuthenticated && (
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search RFQ #, customer, company, product, SKU..."
            className="flex-1 text-xs p-2.5 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
          />
          <select
            value={statusFilter}
            onChange={(e) => {
              const nextStatus = e.target.value;
              setStatusFilter(nextStatus);
              void handleFilter(1, nextStatus, search);
            }}
            className="text-xs p-2.5 bg-[#FAF7F5] border border-gray-200 rounded-xl font-semibold text-[#2D3142]"
          >
            <option value="ALL">All Statuses</option>
            {QUOTATION_STATUS_LIST.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => handleFilter(1, statusFilter, search)}
            className={`${primaryBtnClass} px-4 py-2 rounded-xl text-xs font-bold`}
          >
            Filter
          </button>
        </div>
      )}

      {!isAuthenticated ? (
        <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-8 text-center space-y-3 text-xs">
          <p className="font-bold text-[#1F2421]">Portal Authentication Required</p>
          <p className="text-[#555A6E]">Sign in via Portal Login to view or submit quotation requests.</p>
          <button
            type="button"
            onClick={() => navigateTo('login')}
            className="bg-[#D92550] text-white px-5 py-2.5 rounded-xl font-bold text-xs"
          >
            Go to Portal Login
          </button>
        </div>
      ) : quotationsLoading ? (
        <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-[#555A6E]">
          <Loader2 className="w-4 h-4 animate-spin text-[#D92550]" />
          <span>Loading quotations from backend...</span>
        </div>
      ) : quotationsError ? (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 flex items-center justify-between gap-3 text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{quotationsError}</span>
          </div>
          <button type="button" onClick={() => handleFilter(1)} className="font-bold underline">
            Retry
          </button>
        </div>
      ) : quoteRequests.length === 0 ? (
        <div className="text-center py-12 bg-[#FAF7F5] rounded-3xl border border-dashed border-gray-300 text-xs">
          <Sparkles className="w-10 h-10 text-gray-400 mx-auto mb-2" />
          <h3 className="font-bold text-sm text-[#2D3142]">No Quotation Requests Found</h3>
          <p className="text-gray-500 mt-1">Submit a new RFQ or adjust your search/status filter.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {quoteRequests.map((q) => {
            const detail = detailsById[q.id] || q;
            const isDetailOpen = expandedDetailId === q.id;
            const isPricingOpen = pricingQuoteId === q.id;
            const isTerminal =
              q.status === QUOTATION_STATUSES.ACCEPTED || q.status === QUOTATION_STATUSES.REJECTED;
            const allowedNext = ALLOWED_QUOTATION_TRANSITIONS[q.status] || [];
            const isBusy = busyId === q.id;
            const canSalesExecRespond =
              !isAdmin &&
              auth?.role === 'SALES_EXECUTIVE' &&
              q.status === QUOTATION_STATUSES.QUOTED;

            return (
              <div key={q.id} className="border border-amber-200 bg-amber-50/30 rounded-2xl p-5 text-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 pb-3">
                  <div>
                    <span className="font-bold text-amber-950 text-sm">
                      {q.quotationNumber || q.id}
                    </span>
                    <span className="text-amber-800 block text-[11px]">
                      Customer: <strong>{q.customerName}</strong>
                      {q.companyName ? ` (${q.companyName})` : ''} • {q.customerEmail}
                    </span>
                    <span className="text-[11px] text-[#555A6E] block">
                      Submitted: {q.date} • Requested By: {q.requestedByName} ({q.requestedByRole})
                    </span>
                  </div>
                  <span className={`px-3 py-1 rounded-full font-bold text-[11px] ${getQuotationStatusBadgeClass(q.status)}`}>
                    {q.status}
                  </span>
                </div>

                {/* Line Items */}
                <div className="bg-white rounded-xl border border-amber-100 p-3 space-y-1.5">
                  {(q.items || []).map((item, idx) => (
                    <div key={idx} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-bold text-[#2D3142]">{item.productName}</span>
                        <span className="text-[#555A6E] ml-2 font-mono text-[11px]">
                          ({item.sku}{item.packSize ? ` • ${item.packSize}` : ''}) x {item.quantity}
                        </span>
                      </div>
                      <span className="font-bold text-[#D92550]">
                        {typeof item.lineTotal === 'number'
                          ? `${formatCurrency(item.lineTotal)} (${formatCurrency(item.unitPrice)}/unit)`
                          : 'Awaiting Admin Quote'}
                      </span>
                    </div>
                  ))}
                </div>

                {typeof q.totalAmount === 'number' && (
                  <div className="bg-emerald-50 text-emerald-900 p-3 rounded-xl border border-emerald-200 flex flex-wrap items-center justify-between gap-2 font-bold">
                    <span>Official Quoted Total: {formatCurrency(q.totalAmount)}</span>
                    {q.quotedAt && (
                      <span className="text-[11px] font-normal">
                        Quoted: {new Date(q.quotedAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                )}

                {q.notes && (
                  <p className="text-gray-700 bg-white/80 p-2.5 rounded-xl border border-amber-100">
                    <strong>Request Notes:</strong> {q.notes}
                  </p>
                )}

                {q.adminNotes && (
                  <p className="text-emerald-950 bg-emerald-50/60 p-2.5 rounded-xl border border-emerald-200">
                    <strong>Admin Review Notes:</strong> {q.adminNotes}
                  </p>
                )}

                {actionErrors[q.id] && (
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-rose-800 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{actionErrors[q.id]}</span>
                  </div>
                )}

                {/* Controls Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleDetails(q.id)}
                      className="px-3 py-1.5 rounded-xl border border-gray-200 bg-white font-bold text-[#2D3142] inline-flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" /> {isDetailOpen ? 'Hide Details' : 'Details'}
                    </button>

                    {isAdmin && !isTerminal && (
                      <button
                        type="button"
                        onClick={() => handleOpenPricing(q)}
                        className="px-3 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        {isPricingOpen ? 'Close Quote Form' : 'Review & Price Quote'}
                      </button>
                    )}

                    {canSalesExecRespond && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(q, QUOTATION_STATUSES.ACCEPTED)}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" /> Accept Quote
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(q, QUOTATION_STATUSES.REJECTED)}
                          className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <X className="w-3.5 h-3.5" /> Reject Quote
                        </button>
                      </>
                    )}
                  </div>

                  {isAdmin && !isTerminal && allowedNext.length > 0 && (
                    <div className="flex items-center gap-2">
                      <select
                        disabled={isBusy}
                        value={statusSelections[q.id] || ''}
                        onChange={(e) =>
                          setStatusSelections((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        className="bg-white border border-amber-300 rounded-xl px-2.5 py-1.5 text-xs font-bold text-amber-900"
                      >
                        <option value="">-- Change Status ({q.status}) --</option>
                        {allowedNext.map((st) => (
                          <option key={st} value={st}>
                            Move to {st}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={isBusy || !statusSelections[q.id]}
                        onClick={() => handleStatusChange(q, statusSelections[q.id])}
                        className="bg-[#D92550] text-white px-3 py-1.5 rounded-xl font-bold disabled:opacity-40"
                      >
                        Apply
                      </button>
                    </div>
                  )}
                </div>

                {/* Expanded Details */}
                {isDetailOpen && (
                  <div className="bg-white border border-amber-200 rounded-2xl p-4 space-y-1.5">
                    {detailLoadingId === q.id ? (
                      <span className="text-[#555A6E]">Loading quotation details...</span>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div><strong>Phone:</strong> {detail.customerPhone}</div>
                        <div><strong>Delivery Address:</strong> {detail.deliveryAddress}</div>
                        {detail.reviewedByName && <div><strong>Reviewed By:</strong> {detail.reviewedByName}</div>}
                        <div><strong>Requested Role:</strong> {detail.requestedByRole}</div>
                      </div>
                    )}
                  </div>
                )}

                {/* Admin Item Pricing Form (PUT /api/quotations/:id) */}
                {isAdmin && isPricingOpen && !isTerminal && (
                  <form
                    onSubmit={(e) => handleSubmitPricing(e, q, QUOTATION_STATUSES.QUOTED)}
                    className="bg-white border border-amber-300 rounded-2xl p-4 space-y-3"
                  >
                    <span className="font-bold text-[#1F2421] block">
                      Assign Unit Prices & Admin Review Notes
                    </span>
                    <div className="space-y-2">
                      {(q.items || []).map((item, idx) => (
                        <div
                          key={`${item.productId}-${idx}`}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#FAF7F5] p-2.5 rounded-xl border border-gray-200"
                        >
                          <div>
                            <span className="font-bold text-[#2D3142]">{item.productName}</span>
                            <span className="text-[11px] text-[#555A6E] block">
                              SKU: {item.sku} • Qty: {item.quantity} {item.packSize ? `(${item.packSize})` : ''}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <label className="font-bold text-[#2D3142]">Unit Price (INR):</label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              required
                              value={itemPrices[`${item.productId}-${idx}`] ?? ''}
                              onChange={(e) =>
                                setItemPrices((prev) => ({
                                  ...prev,
                                  [`${item.productId}-${idx}`]: e.target.value,
                                }))
                              }
                              className="w-28 bg-white border border-gray-300 rounded-lg p-1.5 text-xs font-bold"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                    <div>
                      <label className="block font-bold mb-1 text-[#2D3142]">Admin Commercial Notes</label>
                      <textarea
                        rows={2}
                        value={quoteAdminNotes}
                        onChange={(e) => setQuoteAdminNotes(e.target.value)}
                        placeholder="Lead time, freight terms, validity window..."
                        className="w-full bg-[#FAF7F5] border border-gray-300 rounded-xl p-2 text-xs"
                      />
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setPricingQuoteId(null)}
                        className="px-4 py-1.5 rounded-xl border border-gray-300 font-bold"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isBusy}
                        className="px-4 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold disabled:opacity-50"
                      >
                        {isBusy ? 'Saving...' : 'Submit Pricing & Mark QUOTED'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}

          {quotationsPagination?.totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs">
              <span className="text-[#555A6E]">
                Page {quotationsPagination.currentPage} of {quotationsPagination.totalPages} ({quotationsPagination.totalRecords} total)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!quotationsPagination.hasPrevPage}
                  onClick={() => handleFilter(quotationsPagination.currentPage - 1)}
                  className="px-3 py-1.5 rounded-xl border border-gray-200 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={!quotationsPagination.hasNextPage}
                  onClick={() => handleFilter(quotationsPagination.currentPage + 1)}
                  className="px-3 py-1.5 rounded-xl border border-gray-200 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function SampleRequestsSection({ mode = 'USER', accentTheme = 'rose' }) {
  const {
    auth,
    sampleRequests,
    samplePagination,
    samplesLoading,
    samplesError,
    fetchSampleRequests,
    fetchSampleRequestById,
    updateSampleDetails,
    updateSampleStatus,
    cancelSampleRequest,
    openRFQModal,
    navigateTo,
  } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [expandedDetailId, setExpandedDetailId] = useState(null);
  const [detailsById, setDetailsById] = useState({});
  const [detailLoadingId, setDetailLoadingId] = useState(null);
  const [actionErrors, setActionErrors] = useState({});
  const [busyId, setBusyId] = useState(null);

  const [statusSelections, setStatusSelections] = useState({});
  const [adminNoteInputs, setAdminNoteInputs] = useState({});
  const [editingSampleId, setEditingSampleId] = useState(null);
  const [sampleEditForm, setSampleEditForm] = useState({
    adminNotes: '',
    deliveryAddress: '',
    requestNotes: '',
  });

  const isAuthenticated = Boolean(auth?.role);
  const isAdmin = mode === 'ADMIN' && auth?.role === 'ADMIN';
  const primaryBtnClass =
    accentTheme === 'amber'
      ? 'bg-amber-700 hover:bg-amber-800 text-white'
      : 'bg-[#D92550] hover:bg-[#C11B43] text-white';

  const handleFilter = async (page = 1, nextStatus = statusFilter, nextSearch = search) => {
    await fetchSampleRequests({
      page,
      limit: samplePagination?.pageSize || 20,
      status: nextStatus,
      search: nextSearch,
    });
  };

  const handleToggleDetails = async (id) => {
    if (expandedDetailId === id) {
      setExpandedDetailId(null);
      return;
    }
    setExpandedDetailId(id);
    setDetailLoadingId(id);
    setActionErrors((prev) => ({ ...prev, [id]: '' }));
    const res = await fetchSampleRequestById(id);
    if (res.success && res.sampleRequest) {
      setDetailsById((prev) => ({ ...prev, [id]: res.sampleRequest }));
    } else {
      setActionErrors((prev) => ({ ...prev, [id]: res.message || 'Unable to load sample request details.' }));
    }
    setDetailLoadingId(null);
  };

  const handleAdminStatusSubmit = async (s) => {
    const nextStatus = statusSelections[s.id];
    if (!nextStatus) {
      setActionErrors((prev) => ({ ...prev, [s.id]: 'Select a valid status transition first.' }));
      return;
    }
    setActionErrors((prev) => ({ ...prev, [s.id]: '' }));
    setBusyId(s.id);
    const note = adminNoteInputs[s.id];
    const res = await updateSampleStatus(s.id, nextStatus, {
      ...(note && note.trim() ? { adminNotes: note.trim() } : {}),
    });
    setBusyId(null);
    if (!res.success) {
      setActionErrors((prev) => ({ ...prev, [s.id]: res.message || 'Status update failed.' }));
    } else {
      setStatusSelections((prev) => ({ ...prev, [s.id]: '' }));
      setAdminNoteInputs((prev) => ({ ...prev, [s.id]: '' }));
    }
  };

  const handleCancel = async (s) => {
    setActionErrors((prev) => ({ ...prev, [s.id]: '' }));
    setBusyId(s.id);
    const res = await cancelSampleRequest(s.id);
    setBusyId(null);
    if (!res.success) {
      setActionErrors((prev) => ({ ...prev, [s.id]: res.message || 'Unable to cancel sample request.' }));
    }
  };

  const handleOpenEdit = (s) => {
    if (editingSampleId === s.id) {
      setEditingSampleId(null);
      return;
    }
    setSampleEditForm({
      adminNotes: s.adminNotes || '',
      deliveryAddress: s.deliveryAddress || '',
      requestNotes: s.requestNotes || '',
    });
    setActionErrors((prev) => ({ ...prev, [s.id]: '' }));
    setEditingSampleId(s.id);
  };

  const handleSaveEdit = async (e, s) => {
    e.preventDefault();
    setActionErrors((prev) => ({ ...prev, [s.id]: '' }));
    setBusyId(s.id);
    const payload =
      s.status === SAMPLE_REQUEST_STATUSES.DISPATCHED
        ? { adminNotes: sampleEditForm.adminNotes }
        : {
            adminNotes: sampleEditForm.adminNotes,
            deliveryAddress: sampleEditForm.deliveryAddress,
            requestNotes: sampleEditForm.requestNotes,
          };
    const res = await updateSampleDetails(s.id, payload);
    setBusyId(null);
    if (!res.success) {
      setActionErrors((prev) => ({ ...prev, [s.id]: res.message || 'Failed to save sample request updates.' }));
      return;
    }
    setEditingSampleId(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">
            {isAdmin ? 'Sample Request Management' : 'My Sample Requests'}
          </h2>
          <p className="text-xs text-[#555A6E] mt-0.5">
            {isAdmin
              ? 'Approve, reject, dispatch, and track product evaluation sample requests without affecting sales stock.'
              : 'Request lab evaluation samples and track approval, dispatch, and delivery status.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isAuthenticated && (
            <button
              type="button"
              onClick={() => handleFilter(samplePagination?.currentPage || 1)}
              className="bg-[#FAF7F5] border border-gray-200 hover:border-[#D92550] text-[#2D3142] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          )}
          {!isAdmin && (
            <button
              type="button"
              onClick={() => openRFQModal(null, 'SAMPLE')}
              className={`${primaryBtnClass} px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5`}
            >
              <FlaskConical className="w-3.5 h-3.5" /> New Sample Request
            </button>
          )}
        </div>
      </div>

      {isAuthenticated && (
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SAMPLE #, customer, company, product, SKU..."
            className="flex-1 text-xs p-2.5 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
          />
          <select
            value={statusFilter}
            onChange={(e) => {
              const nextStatus = e.target.value;
              setStatusFilter(nextStatus);
              void handleFilter(1, nextStatus, search);
            }}
            className="text-xs p-2.5 bg-[#FAF7F5] border border-gray-200 rounded-xl font-semibold text-[#2D3142]"
          >
            <option value="ALL">All Statuses</option>
            {SAMPLE_REQUEST_STATUS_LIST.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => handleFilter(1, statusFilter, search)}
            className={`${primaryBtnClass} px-4 py-2 rounded-xl text-xs font-bold`}
          >
            Filter
          </button>
        </div>
      )}

      {!isAuthenticated ? (
        <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-8 text-center space-y-3 text-xs">
          <p className="font-bold text-[#1F2421]">Portal Authentication Required</p>
          <p className="text-[#555A6E]">Sign in via Portal Login to view or submit sample requests.</p>
          <button
            type="button"
            onClick={() => navigateTo('login')}
            className="bg-[#D92550] text-white px-5 py-2.5 rounded-xl font-bold text-xs"
          >
            Go to Portal Login
          </button>
        </div>
      ) : samplesLoading ? (
        <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-[#555A6E]">
          <Loader2 className="w-4 h-4 animate-spin text-[#D92550]" />
          <span>Loading sample requests from backend...</span>
        </div>
      ) : samplesError ? (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 flex items-center justify-between gap-3 text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{samplesError}</span>
          </div>
          <button type="button" onClick={() => handleFilter(1)} className="font-bold underline">
            Retry
          </button>
        </div>
      ) : sampleRequests.length === 0 ? (
        <div className="text-center py-12 bg-[#FAF7F5] rounded-3xl border border-dashed border-gray-300 text-xs">
          <FlaskConical className="w-10 h-10 text-gray-400 mx-auto mb-2" />
          <h3 className="font-bold text-sm text-[#2D3142]">No Sample Requests Found</h3>
          <p className="text-gray-500 mt-1">Submit a sample request or adjust your filter criteria.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {sampleRequests.map((s) => {
            const detail = detailsById[s.id] || s;
            const isDetailOpen = expandedDetailId === s.id;
            const isEditOpen = editingSampleId === s.id;
            const isTerminal =
              s.status === SAMPLE_REQUEST_STATUSES.REJECTED ||
              s.status === SAMPLE_REQUEST_STATUSES.DELIVERED ||
              s.status === SAMPLE_REQUEST_STATUSES.CANCELLED;
            const isEligibleForCancel =
              s.status === SAMPLE_REQUEST_STATUSES.NEW ||
              s.status === SAMPLE_REQUEST_STATUSES.UNDER_REVIEW;
            const allowedNext = ALLOWED_SAMPLE_ADMIN_TRANSITIONS[s.status] || [];
            const isBusy = busyId === s.id;

            return (
              <div key={s.id} className="border border-gray-200 rounded-2xl p-5 text-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                  <div>
                    <span className="font-bold text-[#2D3142] text-sm">
                      {s.sampleRequestNumber || s.id}
                    </span>
                    <span className="text-[#555A6E] block text-[11px]">
                      Customer: <strong>{s.customerName}</strong>
                      {s.companyName ? ` (${s.companyName})` : ''} • {s.customerEmail}
                    </span>
                    <span className="text-[11px] text-gray-500 block">
                      Submitted: {s.date} • Requested By: {s.requestedByName} ({s.requestedByRole})
                    </span>
                  </div>
                  <span className={`px-3 py-1 rounded-full font-bold text-[11px] ${getSampleStatusBadgeClass(s.status)}`}>
                    {s.status}
                  </span>
                </div>

                {/* Items */}
                <div className="bg-[#FAF7F5] rounded-xl border border-gray-200 p-3 space-y-1.5">
                  {(s.items || []).map((item, idx) => (
                    <div key={idx} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-bold text-[#2D3142]">{item.productName}</span>
                        <span className="text-[#555A6E] ml-2 font-mono text-[11px]">
                          ({item.sku} • {item.packSize})
                        </span>
                      </div>
                      <span className="font-bold text-[#D92550]">Qty: {item.quantity}</span>
                    </div>
                  ))}
                </div>

                {s.requestNotes && (
                  <p className="text-gray-700 bg-[#FAF7F5] p-2.5 rounded-xl border border-gray-200">
                    <strong>Evaluation Notes:</strong> {s.requestNotes}
                  </p>
                )}

                {s.adminNotes && (
                  <p className="text-emerald-950 bg-emerald-50/70 p-2.5 rounded-xl border border-emerald-200">
                    <strong>Admin Notes:</strong> {s.adminNotes}
                  </p>
                )}

                {actionErrors[s.id] && (
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-rose-800 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{actionErrors[s.id]}</span>
                  </div>
                )}

                {/* Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleDetails(s.id)}
                      className="px-3 py-1.5 rounded-xl border border-gray-200 bg-[#FAF7F5] font-bold text-[#2D3142] inline-flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" /> {isDetailOpen ? 'Hide Details' : 'Details'}
                    </button>

                    {isEligibleForCancel && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleCancel(s)}
                        className="px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-bold inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" /> Cancel Request
                      </button>
                    )}

                    {isAdmin && !isTerminal && (
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(s)}
                        className="px-3 py-1.5 rounded-xl border border-gray-200 bg-white font-bold text-[#2D3142] inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> {isEditOpen ? 'Close Edit' : 'Admin Review / Edit'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Admin Status Transition Bar */}
                {isAdmin && !isTerminal && allowedNext.length > 0 && (
                  <div className="bg-[#FAF7F5] p-3 rounded-xl border border-gray-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <select
                      disabled={isBusy}
                      value={statusSelections[s.id] || ''}
                      onChange={(e) =>
                        setStatusSelections((prev) => ({ ...prev, [s.id]: e.target.value }))
                      }
                      className="bg-white border border-[#D92550] rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#D92550]"
                    >
                      <option value="">-- Transition ({s.status}) --</option>
                      {allowedNext.map((st) => (
                        <option key={st} value={st}>
                          Move to {st}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      disabled={isBusy}
                      value={adminNoteInputs[s.id] || ''}
                      onChange={(e) =>
                        setAdminNoteInputs((prev) => ({ ...prev, [s.id]: e.target.value }))
                      }
                      placeholder="Optional admin dispatch / review note..."
                      className="flex-1 bg-white border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={isBusy || !statusSelections[s.id]}
                      onClick={() => handleAdminStatusSubmit(s)}
                      className="bg-[#D92550] hover:bg-[#C11B43] text-white px-4 py-1.5 rounded-lg font-bold disabled:opacity-40"
                    >
                      {isBusy ? 'Saving...' : 'Update Status'}
                    </button>
                  </div>
                )}

                {isDetailOpen && (
                  <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-4 space-y-1.5">
                    {detailLoadingId === s.id ? (
                      <span className="text-[#555A6E]">Loading sample request details...</span>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div><strong>Phone:</strong> {detail.customerPhone}</div>
                        <div><strong>Delivery Address:</strong> {detail.deliveryAddress}</div>
                        {detail.reviewedByName && <div><strong>Reviewed By:</strong> {detail.reviewedByName}</div>}
                        {detail.reviewedAt && (
                          <div><strong>Reviewed At:</strong> {new Date(detail.reviewedAt).toLocaleString()}</div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {isAdmin && isEditOpen && !isTerminal && (
                  <form
                    onSubmit={(e) => handleSaveEdit(e, s)}
                    className="bg-[#FAF7F5] border border-gray-300 rounded-2xl p-4 space-y-3"
                  >
                    <span className="font-bold text-[#1F2421] block">
                      {s.status === SAMPLE_REQUEST_STATUSES.DISPATCHED
                        ? 'Update Admin Notes (Details locked after DISPATCHED)'
                        : 'Update Sample Request Notes & Delivery Details'}
                    </span>
                    {s.status !== SAMPLE_REQUEST_STATUSES.DISPATCHED && (
                      <>
                        <div>
                          <label className="block font-bold mb-1">Delivery Address</label>
                          <input
                            type="text"
                            required
                            value={sampleEditForm.deliveryAddress}
                            onChange={(e) =>
                              setSampleEditForm({ ...sampleEditForm, deliveryAddress: e.target.value })
                            }
                            className="w-full bg-white border border-gray-300 rounded-xl p-2 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block font-bold mb-1">Evaluation Request Notes</label>
                          <input
                            type="text"
                            value={sampleEditForm.requestNotes}
                            onChange={(e) =>
                              setSampleEditForm({ ...sampleEditForm, requestNotes: e.target.value })
                            }
                            className="w-full bg-white border border-gray-300 rounded-xl p-2 text-xs"
                          />
                        </div>
                      </>
                    )}
                    <div>
                      <label className="block font-bold mb-1">Admin Notes</label>
                      <textarea
                        rows={2}
                        value={sampleEditForm.adminNotes}
                        onChange={(e) =>
                          setSampleEditForm({ ...sampleEditForm, adminNotes: e.target.value })
                        }
                        className="w-full bg-white border border-gray-300 rounded-xl p-2 text-xs"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingSampleId(null)}
                        className="px-4 py-1.5 rounded-xl border border-gray-300 font-bold"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isBusy}
                        className="px-4 py-1.5 rounded-xl bg-[#2D3142] text-white font-bold disabled:opacity-50"
                      >
                        Save Updates
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}

          {samplePagination?.totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs">
              <span className="text-[#555A6E]">
                Page {samplePagination.currentPage} of {samplePagination.totalPages} ({samplePagination.totalRecords} total)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!samplePagination.hasPrevPage}
                  onClick={() => handleFilter(samplePagination.currentPage - 1)}
                  className="px-3 py-1.5 rounded-xl border border-gray-200 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={!samplePagination.hasNextPage}
                  onClick={() => handleFilter(samplePagination.currentPage + 1)}
                  className="px-3 py-1.5 rounded-xl border border-gray-200 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
