import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { formatCurrency } from '../utils/formatCurrency';
import { ORDER_STATUS_LIST, getOrderStatusBadgeClass } from '../utils/orderMapper';
import OrderTrackingPanel from '../components/OrderTrackingPanel';
import { QuotationsSection, SampleRequestsSection } from '../components/QuotationSampleLists';
import {
  Briefcase,
  PlusCircle,
  ShoppingBag,
  Package,
  Search,
  AlertCircle,
  LogOut,
  Building2,
  ChevronRight,
  Truck,
  Eye,
  RefreshCw,
  Loader2,
  Sparkles,
  FlaskConical,
  Heart,
} from 'lucide-react';

export default function WorkerDashboardPage() {
  const {
    auth,
    logoutUser,
    orders,
    ordersPagination,
    ordersLoading,
    ordersError,
    fetchOrders,
    fetchOrderById,
    fetchOrderTracking,
    quoteRequests,
    quotationsPagination,
    sampleRequests,
    samplePagination,
    products,
    productsPagination,
    productsLoading,
    productsError,
    fetchProducts,
    inventory,
    fetchInventory,
    wishlist,
    wishlistProducts,
    wishlistLoading,
    wishlistError,
    fetchWishlist,
    toggleWishlist,
    isWishlisted,
    createWorkerOrder,
    navigateTo,
  } = useApp();

  // All React state hooks MUST be declared unconditionally before role guard returns
  const [activeTab, setActiveTab] = useState('my-orders'); // 'my-orders' | 'create-order' | 'quotes' | 'samples' | 'catalog-lookup' | 'wishlist'
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');
  const [expandedDetailOrderId, setExpandedDetailOrderId] = useState(null);
  const [orderDetailsById, setOrderDetailsById] = useState({});
  const [detailLoadingId, setDetailLoadingId] = useState(null);
  const [detailErrorById, setDetailErrorById] = useState({});
  const [expandedTrackingOrderId, setExpandedTrackingOrderId] = useState(null);
  const [trackingByOrderId, setTrackingByOrderId] = useState({});
  const [trackingLoadingId, setTrackingLoadingId] = useState(null);
  const [trackingErrorById, setTrackingErrorById] = useState({});

  const [createError, setCreateError] = useState('');
  const [isCreatingOrder, setIsCreatingOrder] = useState(false);

  // New Client Order Form State
  const [clientOrderForm, setClientOrderForm] = useState({
    customerName: '',
    companyName: '',
    email: '',
    phone: '',
    shippingAddress: '',
    paymentType: 'Purchase Order Credit 30 Days',
    clientNotes: ''
  });

  const [selectedItems, setSelectedItems] = useState([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState('ALL');

  // Role Security Check Guard (supports backend SALES_EXECUTIVE and legacy WORKER alias)
  const isSalesExec =
    auth?.role === 'SALES_EXECUTIVE' || auth?.role === 'WORKER' || auth?.role === 'SALES_MANAGER';
  if (!isSalesExec) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center space-y-6">
        <div className="bg-white border border-[#F0E1E4] rounded-3xl p-8 shadow-2xl space-y-4 max-w-md mx-auto">
          <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center mx-auto">
            <Briefcase className="w-8 h-8" />
          </div>
          <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Sales Executive Access Required</h2>
          <p className="text-xs text-[#555A6E] leading-relaxed">
            You must be logged in with a Sales Executive account to access client order creation, assigned order tracking, and product lookup tools.
          </p>
          <div className="pt-2">
            <button
              onClick={() => navigateTo('login')}
              className="bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs uppercase px-6 py-3 rounded-xl shadow-md w-full"
            >
              Go to Portal Login (Sales Executive Access)
            </button>
          </div>
        </div>
      </div>
    );
  }

  const currentWorker = auth.currentUser;
  // Backend GET /api/orders automatically scopes SALES_EXECUTIVE to orders they created
  const workerOrders = orders;
  const inventoryByProductId = new Map(inventory.map((inv) => [String(inv.id), inv]));

  // Add Item to Client Order (uses MongoDB product ID and rejects OUT_OF_STOCK)
  const handleAddItem = (product) => {
    setCreateError('');
    if (!product || product.availabilityStatus === 'OUT_OF_STOCK') {
      setCreateError(`"${product?.name || 'Selected product'}" is currently OUT_OF_STOCK.`);
      return;
    }
    const defaultPackSize = product.packSizes?.length ? product.packSizes[0] : '1 kg Bottle';
    setSelectedItems((prev) => {
      const existingIdx = prev.findIndex(
        (it) => it.productId === product.id && it.packSize === defaultPackSize
      );
      if (existingIdx > -1) {
        return prev.map((it, idx) =>
          idx === existingIdx ? { ...it, quantity: it.quantity + 1 } : it
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          sku: product.sku,
          packSize: defaultPackSize,
          price: typeof product.price === 'number' ? product.price : 0,
          quantity: 1,
        },
      ];
    });
  };

  const handleRemoveItem = (index) => {
    setSelectedItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateItemQty = (index, qty) => {
    setSelectedItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, quantity: Math.max(1, parseInt(qty) || 1) } : item))
    );
  };

  const calculateTotal = () => {
    return selectedItems.reduce((acc, item) => acc + item.price * item.quantity, 0);
  };

  const handleFilterOrders = async (nextPage = 1, nextStatus = orderStatusFilter, nextSearch = orderSearch) => {
    await fetchOrders({
      page: nextPage,
      limit: ordersPagination?.pageSize || 20,
      status: nextStatus,
      search: nextSearch,
    });
  };

  const handleToggleOrderDetail = async (orderId) => {
    if (expandedDetailOrderId === orderId) {
      setExpandedDetailOrderId(null);
      return;
    }
    setExpandedDetailOrderId(orderId);
    setDetailLoadingId(orderId);
    setDetailErrorById((prev) => ({ ...prev, [orderId]: '' }));
    const res = await fetchOrderById(orderId);
    if (res.success && res.order) {
      setOrderDetailsById((prev) => ({ ...prev, [orderId]: res.order }));
    } else {
      setDetailErrorById((prev) => ({ ...prev, [orderId]: res.message || 'Failed to load order details.' }));
    }
    setDetailLoadingId(null);
  };

  const handleLoadOrderTracking = async (orderId, forceRefresh = false) => {
    if (!forceRefresh && expandedTrackingOrderId === orderId) {
      setExpandedTrackingOrderId(null);
      return;
    }
    setExpandedTrackingOrderId(orderId);
    setTrackingLoadingId(orderId);
    setTrackingErrorById((prev) => ({ ...prev, [orderId]: '' }));
    const res = await fetchOrderTracking(orderId);
    if (res.success && res.tracking) {
      setTrackingByOrderId((prev) => ({ ...prev, [orderId]: res.tracking }));
    } else {
      setTrackingErrorById((prev) => ({
        ...prev,
        [orderId]: res.message || 'Failed to load order tracking.',
      }));
    }
    setTrackingLoadingId(null);
  };

  const handleCreateOrderSubmit = async (e) => {
    e.preventDefault();
    setCreateError('');
    if (selectedItems.length === 0) {
      setCreateError('Please select at least one active product from the SKFF catalog.');
      return;
    }

    setIsCreatingOrder(true);
    try {
      const result = await createWorkerOrder({
        customerName: clientOrderForm.customerName,
        customerEmail: clientOrderForm.email,
        customerPhone: clientOrderForm.phone,
        deliveryAddress: clientOrderForm.shippingAddress,
        items: selectedItems,
        notes: [
          clientOrderForm.companyName ? `Company: ${clientOrderForm.companyName}` : '',
          clientOrderForm.clientNotes,
        ]
          .filter(Boolean)
          .join(' | '),
      });

      if (!result?.success) {
        setCreateError(result?.message || 'Failed to create client order.');
        return;
      }

      setClientOrderForm({
        customerName: '',
        companyName: '',
        email: '',
        phone: '',
        shippingAddress: '',
        paymentType: 'Purchase Order Credit 30 Days',
        clientNotes: '',
      });
      setSelectedItems([]);
      setActiveTab('my-orders');
    } finally {
      setIsCreatingOrder(false);
    }
  };

  const filteredCatalog = products.filter(
    (p) =>
      p.name.toLowerCase().includes(catalogSearch.toLowerCase()) ||
      p.sku.toLowerCase().includes(catalogSearch.toLowerCase()) ||
      p.category.toLowerCase().includes(catalogSearch.toLowerCase())
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      
      {/* Worker Header Banner */}
      <div className="bg-gradient-to-r from-amber-700 via-amber-800 to-amber-900 text-white p-6 md:p-8 rounded-3xl shadow-xl flex flex-col sm:flex-row items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-white/10 border border-white/20 text-white flex items-center justify-center font-bold shrink-0">
            <Briefcase className="w-7 h-7 text-amber-200" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="bg-amber-400 text-amber-950 text-[10px] font-extrabold uppercase tracking-widest px-2.5 py-0.5 rounded-full">
                Sales Executive Portal
              </span>
              {currentWorker?.department && (
                <span className="text-amber-200 text-xs font-semibold">• {currentWorker.department}</span>
              )}
            </div>
            <h1 className="font-serif-skff text-2xl md:text-3xl font-bold mt-1">{currentWorker?.name || 'Sales Executive'}</h1>
            <p className="text-xs text-amber-100 font-medium mt-0.5">
              {currentWorker?.title ? `${currentWorker.title} (${currentWorker?.email})` : currentWorker?.email}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={logoutUser}
            className="bg-white/10 hover:bg-white/20 text-white border border-white/30 px-4 py-2 rounded-full text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors"
          >
            <LogOut className="w-4 h-4" /> Log Out
          </button>
        </div>
      </div>

      {/* Main Grid Layout: Sidebar Navigation + Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Navigation Sidebar */}
        <div className="lg:col-span-3 bg-white border border-[#F0E1E4] rounded-3xl p-4 shadow-sm space-y-2">
          
          <div className="p-3 bg-amber-50 border border-amber-100 rounded-2xl mb-2 text-xs text-amber-900 font-medium">
            <span className="font-bold block text-amber-950">Logged in as Sales Executive</span>
            <span className="text-[10px] text-amber-800">Manage client orders, track shipments, respond to quotes, request samples, and inspect live stock.</span>
          </div>

          {[
            { id: 'my-orders', label: `My Orders (${ordersPagination?.totalRecords || workerOrders.length})`, icon: ShoppingBag },
            { id: 'create-order', label: 'Create Client Order', icon: PlusCircle },
            { id: 'quotes', label: `My Quotations (${quotationsPagination?.totalRecords || quoteRequests.length})`, icon: Sparkles },
            { id: 'samples', label: `My Sample Requests (${samplePagination?.totalRecords || sampleRequests.length})`, icon: FlaskConical },
            { id: 'catalog-lookup', label: `Catalog & Inventory (${productsPagination?.totalRecords || products.length})`, icon: Package },
            { id: 'wishlist', label: `Saved Wishlist (${wishlist.length})`, icon: Heart }
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-xs font-bold transition-all text-left ${
                  isActive
                    ? 'bg-amber-700 text-white shadow-xs'
                    : 'text-[#555A6E] hover:bg-[#FAF7F5] hover:text-[#2D3142]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Workspace Panel */}
        <div className="lg:col-span-9 bg-white border border-[#F0E1E4] rounded-3xl p-6 md:p-8 shadow-sm space-y-6">
          
          {/* TAB 1: MY ASSIGNED & CREATED ORDERS */}
          {activeTab === 'my-orders' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">My Sales Orders</h2>
                  <p className="text-xs text-[#555A6E] mt-0.5">Orders created by your sales desk with live status and shipment tracking.</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleFilterOrders(ordersPagination?.currentPage || 1)}
                    className="bg-[#FAF7F5] border border-gray-200 hover:border-amber-600 text-[#2D3142] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh
                  </button>
                  <button
                    onClick={() => setActiveTab('create-order')}
                    className="bg-amber-700 hover:bg-amber-800 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs"
                  >
                    <PlusCircle className="w-4 h-4" /> Create New Order
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search order #, customer, SKU..."
                  className="flex-1 text-xs p-2.5 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-amber-600"
                />
                <select
                  value={orderStatusFilter}
                  onChange={(e) => {
                    const nextStatus = e.target.value;
                    setOrderStatusFilter(nextStatus);
                    void handleFilterOrders(1, nextStatus, orderSearch);
                  }}
                  className="text-xs p-2.5 bg-[#FAF7F5] border border-gray-200 rounded-xl font-semibold text-[#2D3142]"
                >
                  <option value="ALL">All Statuses</option>
                  {ORDER_STATUS_LIST.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleFilterOrders(1, orderStatusFilter, orderSearch)}
                  className="bg-amber-700 hover:bg-amber-800 text-white px-4 py-2 rounded-xl text-xs font-bold"
                >
                  Filter
                </button>
              </div>

              {ordersLoading ? (
                <div className="bg-[#FAF7F5] rounded-3xl border border-gray-200 p-10 flex items-center justify-center gap-2 text-xs text-[#555A6E]">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-700" />
                  <span>Loading sales orders...</span>
                </div>
              ) : ordersError ? (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 flex items-center justify-between gap-3 text-xs text-rose-800">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{ordersError}</span>
                  </div>
                  <button type="button" onClick={() => handleFilterOrders(1)} className="font-bold underline">
                    Retry
                  </button>
                </div>
              ) : workerOrders.length === 0 ? (
                <div className="text-center py-12 bg-[#FAF7F5] rounded-3xl border border-dashed border-gray-300">
                  <ShoppingBag className="w-10 h-10 text-gray-400 mx-auto mb-2" />
                  <h3 className="font-bold text-sm text-[#2D3142]">No Client Orders Found</h3>
                  <p className="text-xs text-gray-500 mt-1">Create a new order based on client requirements to submit to Admin.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {workerOrders.map((ord) => {
                    const detailOrder = orderDetailsById[ord.id] || ord;
                    const isDetailOpen = expandedDetailOrderId === ord.id;
                    const isTrackingOpen = expandedTrackingOrderId === ord.id;

                    return (
                      <div key={ord.id} className="border border-gray-200 rounded-2xl p-5 text-xs space-y-3 hover:border-amber-300 transition-colors">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-[#2D3142] text-sm">{ord.orderNumber || ord.id}</span>
                              <span className="text-[10px] text-gray-400 font-mono">Date: {ord.date}</span>
                            </div>
                            <span className="text-[#555A6E] block font-medium mt-0.5">
                              Client: <strong>{ord.customerName}</strong> ({ord.customerEmail})
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="text-[10px] uppercase font-bold text-gray-500">Status:</span>
                            <span className={`px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider ${getOrderStatusBadgeClass(ord.status)}`}>
                              {ord.status}
                            </span>
                          </div>
                        </div>

                        {/* Items details */}
                        <div className="bg-[#FAF7F5] p-3 rounded-xl space-y-1.5">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block">Ordered Items & Quantities:</span>
                          {ord.items.map((it, idx) => (
                            <div key={idx} className="flex justify-between items-center text-xs text-[#2D3142]">
                              <span>• {it.productName || it.name} ({it.packSize || 'Standard'}) x {it.quantity}</span>
                              <span className="font-bold text-gray-700">{formatCurrency(it.lineTotal ?? it.unitPrice * it.quantity)}</span>
                            </div>
                          ))}
                        </div>

                        {/* Notes & Specs */}
                        {ord.notes && (
                          <div className="text-gray-600 italic bg-amber-50/50 p-2.5 rounded-xl border border-amber-100 font-mono text-[11px]">
                            <strong>Client Requirements / Notes:</strong> "{ord.notes}"
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-gray-500">
                          <span>Contact: {ord.customerEmail} | {ord.customerPhone}</span>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleToggleOrderDetail(ord.id)}
                              className="px-3 py-1.5 rounded-xl border border-gray-200 bg-[#FAF7F5] text-[#2D3142] font-bold inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" /> {isDetailOpen ? 'Hide Details' : 'Details'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleLoadOrderTracking(ord.id)}
                              className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold inline-flex items-center gap-1"
                            >
                              <Truck className="w-3.5 h-3.5" /> {isTrackingOpen ? 'Hide Tracking' : 'Track Order'}
                            </button>
                            <span className="font-bold text-[#D92550] text-sm ml-1">Total: {formatCurrency(ord.totalAmount)}</span>
                          </div>
                        </div>

                        {isDetailOpen && (
                          <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-4 space-y-1.5 text-xs">
                            {detailLoadingId === ord.id ? (
                              <span>Loading order details...</span>
                            ) : detailErrorById[ord.id] ? (
                              <span className="text-rose-700">{detailErrorById[ord.id]}</span>
                            ) : (
                              <>
                                <p><strong>Delivery Address:</strong> {detailOrder.deliveryAddress}</p>
                                <p><strong>Subtotal:</strong> {formatCurrency(detailOrder.subtotal)} • <strong>Server Total:</strong> {formatCurrency(detailOrder.totalAmount)}</p>
                              </>
                            )}
                          </div>
                        )}

                        {isTrackingOpen && (
                          <OrderTrackingPanel
                            trackingData={trackingByOrderId[ord.id]}
                            loading={trackingLoadingId === ord.id}
                            error={trackingErrorById[ord.id]}
                            onRefresh={() => handleLoadOrderTracking(ord.id, true)}
                          />
                        )}
                      </div>
                    );
                  })}

                  {ordersPagination?.totalPages > 1 && (
                    <div className="flex items-center justify-between pt-2 text-xs">
                      <span className="text-[#555A6E]">
                        Page {ordersPagination.currentPage} of {ordersPagination.totalPages} ({ordersPagination.totalRecords} total)
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={!ordersPagination.hasPrevPage}
                          onClick={() => handleFilterOrders(ordersPagination.currentPage - 1)}
                          className="px-3 py-1.5 rounded-xl border border-gray-200 disabled:opacity-40"
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          disabled={!ordersPagination.hasNextPage}
                          onClick={() => handleFilterOrders(ordersPagination.currentPage + 1)}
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
          )}

          {/* TAB 2: CREATE NEW CLIENT ORDER */}
          {activeTab === 'create-order' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Create Client Order</h2>
                <p className="text-xs text-[#555A6E] mt-0.5">Log client specifications, required products, and submit directly to Admin for processing.</p>
              </div>

              <form onSubmit={handleCreateOrderSubmit} className="space-y-6 text-xs">
                
                {/* Section 1: Client Information */}
                <div className="bg-[#FAF7F5] p-5 rounded-2xl border border-gray-200 space-y-4">
                  <h3 className="font-bold text-sm text-[#2D3142] flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-amber-700" /> Client & Company Contact Details
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-bold mb-1 text-[#2D3142]">Client Contact Name *</label>
                      <input
                        type="text"
                        required
                        value={clientOrderForm.customerName}
                        onChange={(e) => setClientOrderForm({ ...clientOrderForm, customerName: e.target.value })}
                        placeholder="e.g. Vikramaditya Reddy"
                        className="w-full p-2.5 bg-white border border-gray-300 rounded-xl"
                      />
                    </div>

                    <div>
                      <label className="block font-bold mb-1 text-[#2D3142]">Company Name *</label>
                      <input
                        type="text"
                        required
                        value={clientOrderForm.companyName}
                        onChange={(e) => setClientOrderForm({ ...clientOrderForm, companyName: e.target.value })}
                        placeholder="e.g. Hyderabad Beverage Innovators"
                        className="w-full p-2.5 bg-white border border-gray-300 rounded-xl"
                      />
                    </div>

                    <div>
                      <label className="block font-bold mb-1 text-[#2D3142]">Client Email Address *</label>
                      <input
                        type="email"
                        required
                        value={clientOrderForm.email}
                        onChange={(e) => setClientOrderForm({ ...clientOrderForm, email: e.target.value })}
                        placeholder="e.g. vikram@hbi-labs.in"
                        className="w-full p-2.5 bg-white border border-gray-300 rounded-xl"
                      />
                    </div>

                    <div>
                      <label className="block font-bold mb-1 text-[#2D3142]">Phone / WhatsApp *</label>
                      <input
                        type="tel"
                        required
                        value={clientOrderForm.phone}
                        onChange={(e) => setClientOrderForm({ ...clientOrderForm, phone: e.target.value })}
                        placeholder="e.g. +91 98765 00112"
                        className="w-full p-2.5 bg-white border border-gray-300 rounded-xl"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold mb-1 text-[#2D3142]">Delivery / Shipping Address *</label>
                    <textarea
                      rows={2}
                      required
                      value={clientOrderForm.shippingAddress}
                      onChange={(e) => setClientOrderForm({ ...clientOrderForm, shippingAddress: e.target.value })}
                      placeholder="Enter plant or R&D facility address..."
                      className="w-full p-2.5 bg-white border border-gray-300 rounded-xl"
                    />
                  </div>
                </div>

                {/* Section 2: Product Selection */}
                <div className="bg-[#FAF7F5] p-5 rounded-2xl border border-gray-200 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sm text-[#2D3142] flex items-center gap-2">
                      <Package className="w-4 h-4 text-amber-700" /> Select Products & Specifications
                    </h3>
                  </div>

                  {/* Added Items List */}
                  <div className="space-y-2">
                    {selectedItems.map((item, idx) => (
                      <div key={idx} className="bg-white p-3 rounded-xl border border-gray-200 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex-1 min-w-[200px]">
                          <span className="font-bold text-[#2D3142] block text-xs">{item.name}</span>
                          <span className="text-[10px] text-gray-500 font-mono">SKU: {item.sku} | {item.packSize}</span>
                        </div>

                        <div className="flex items-center gap-4">
                          <div>
                            <span className="text-[10px] text-gray-400 block font-bold">Qty</span>
                            <input
                              type="number"
                              min="1"
                              value={item.quantity}
                              onChange={(e) => handleUpdateItemQty(idx, e.target.value)}
                              className="w-16 p-1 bg-[#FAF7F5] border rounded-lg text-xs font-bold text-center"
                            />
                          </div>

                          <div>
                            <span className="text-[10px] text-gray-400 block font-bold">Subtotal</span>
                            <span className="font-bold text-[#D92550] text-xs">{formatCurrency(item.price * item.quantity)}</span>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveItem(idx)}
                            className="text-red-500 hover:text-red-700 text-xs font-bold underline"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Add from Catalogue search dropdown */}
                  <div className="pt-2">
                    <label className="block font-bold mb-1 text-[#2D3142]">Add Product from SKFF Catalogue</label>
                    <select
                      onChange={(e) => {
                        const target = products.find((p) => p.id === e.target.value);
                        if (target) handleAddItem(target);
                        e.target.value = '';
                      }}
                      defaultValue=""
                      className="w-full p-2.5 bg-white border border-gray-300 rounded-xl"
                    >
                      <option value="" disabled>-- Select a Flavour or Fragrance product --</option>
                      {products.slice(0, 50).map((p) => (
                        <option
                          key={p.id}
                          value={p.id}
                          disabled={p.availabilityStatus === 'OUT_OF_STOCK'}
                        >
                          {p.name} ({p.sku}) — {formatCurrency(p.price)} {p.availabilityStatus === 'OUT_OF_STOCK' ? '[OUT OF STOCK]' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Section 3: Client Requirements & Notes */}
                <div className="bg-[#FAF7F5] p-5 rounded-2xl border border-gray-200 space-y-3">
                  <h3 className="font-bold text-sm text-[#2D3142]">Client Requirements & Technical Notes</h3>
                  <textarea
                    rows={3}
                    value={clientOrderForm.clientNotes}
                    onChange={(e) => setClientOrderForm({ ...clientOrderForm, clientNotes: e.target.value })}
                    placeholder="Enter specific client requirements (e.g. target dosage, oil vs water solubility, temperature stability, certification needs...)"
                    className="w-full p-2.5 bg-white border border-gray-300 rounded-xl"
                  />
                </div>

                {createError && (
                  <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start gap-2.5 text-xs text-rose-800">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{createError}</span>
                  </div>
                )}

                {/* Submit Order Footer */}
                <div className="flex items-center justify-between pt-4 border-t border-gray-200">
                  <div>
                    <span className="text-xs text-gray-500 block">Estimated Subtotal (Server-verified on submit):</span>
                    <span className="font-serif-skff font-bold text-2xl text-[#D92550]">{formatCurrency(calculateTotal())}</span>
                  </div>

                  <button
                    type="submit"
                    disabled={isCreatingOrder}
                    className="bg-amber-700 hover:bg-amber-800 text-white px-8 py-3 rounded-xl font-bold text-xs uppercase tracking-wider shadow-md flex items-center gap-2 disabled:opacity-60"
                  >
                    {isCreatingOrder ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Submitting Order...
                      </>
                    ) : (
                      <>
                        Submit Order to Admin Team
                        <ChevronRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>

              </form>
            </div>
          )}

          {/* TAB 3: QUOTATIONS (SALES EXECUTIVE OWN) */}
          {activeTab === 'quotes' && <QuotationsSection mode="USER" accentTheme="amber" />}

          {/* TAB 4: SAMPLE REQUESTS (SALES EXECUTIVE OWN) */}
          {activeTab === 'samples' && <SampleRequestsSection mode="USER" accentTheme="amber" />}

          {/* TAB 5: CATALOG & INVENTORY LOOKUP (READ-ONLY FOR SALES EXECUTIVE) */}
          {activeTab === 'catalog-lookup' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">SKFF Catalog & Inventory Lookup</h2>
                  <p className="text-xs text-[#555A6E]">
                    Browse live formulations, SKUs, stock availability, and save items to your wishlist.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    void fetchProducts({
                      page: productsPagination?.currentPage || 1,
                      limit: 20,
                      category: catalogCategory,
                      search: catalogSearch,
                    });
                    void fetchInventory({ page: 1, limit: 20, category: catalogCategory, search: catalogSearch });
                  }}
                  className="bg-[#FAF7F5] border border-gray-200 hover:border-amber-600 text-[#2D3142] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Refresh
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Search product name or SKU..."
                    className="w-full pl-9 pr-4 py-2.5 bg-[#FAF7F5] border border-gray-300 rounded-xl text-xs"
                  />
                </div>
                <select
                  value={catalogCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    setCatalogCategory(nextCat);
                    void fetchProducts({ page: 1, limit: 20, category: nextCat, search: catalogSearch });
                  }}
                  className="text-xs p-2.5 bg-[#FAF7F5] border border-gray-300 rounded-xl font-semibold text-[#2D3142]"
                >
                  <option value="ALL">All Categories</option>
                  <option value="FLAVOURS">Flavours</option>
                  <option value="FRAGRANCES">Fragrances</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    fetchProducts({ page: 1, limit: 20, category: catalogCategory, search: catalogSearch })
                  }
                  className="bg-amber-700 hover:bg-amber-800 text-white px-4 py-2 rounded-xl text-xs font-bold"
                >
                  Search
                </button>
              </div>

              {productsLoading ? (
                <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-[#555A6E]">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-700" />
                  <span>Loading live catalog & inventory...</span>
                </div>
              ) : productsError ? (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-rose-800">
                  <span>{productsError}</span>
                  <button
                    type="button"
                    onClick={() => fetchProducts({ page: 1, limit: 20 })}
                    className="font-bold underline"
                  >
                    Retry
                  </button>
                </div>
              ) : filteredCatalog.length === 0 ? (
                <div className="text-center py-10 bg-[#FAF7F5] rounded-2xl border border-dashed border-gray-300 text-xs text-[#555A6E]">
                  No catalog products found matching your search.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {filteredCatalog.map((p) => {
                      const invMatch = inventoryByProductId.get(String(p.id));
                      const stockQty = invMatch?.stockQuantity ?? p.stockQuantity ?? 0;
                      const availLabel = invMatch?.availability || p.availability;
                      const wish = isWishlisted(p.id);
                      return (
                        <div key={p.id} className="border border-gray-200 rounded-2xl p-4 flex gap-3 hover:border-amber-300 transition-colors">
                          {p.image ? (
                            <img src={p.image} alt={p.name} className="w-16 h-16 rounded-xl object-cover shrink-0" />
                          ) : (
                            <div className="w-16 h-16 rounded-xl bg-[#FAF7F5] border border-gray-200 flex items-center justify-center text-[10px] font-bold text-[#8A90A3] shrink-0">
                              SKFF
                            </div>
                          )}
                          <div className="text-xs space-y-1 flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="bg-[#FCE7EC] text-[#D92550] text-[9px] font-bold px-2 py-0.5 rounded uppercase">
                                {p.categoryLabel || p.category}
                              </span>
                              <button
                                type="button"
                                onClick={() => void toggleWishlist(p.id)}
                                title={wish ? 'Remove from Wishlist' : 'Save to Wishlist'}
                                className={`p-1 rounded-full border transition-colors ${
                                  wish
                                    ? 'bg-[#FCE7EC] border-[#F9D5E1] text-[#D92550]'
                                    : 'bg-white border-gray-200 text-gray-400 hover:text-[#D92550]'
                                }`}
                              >
                                <Heart className={`w-3.5 h-3.5 ${wish ? 'fill-current' : ''}`} />
                              </button>
                            </div>
                            <h4 className="font-bold text-[#2D3142] truncate">{p.name}</h4>
                            <p className="text-gray-500 text-[10px] font-mono">SKU: {p.sku}</p>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                              <span className="font-bold text-[#D92550]">
                                {formatCurrency(p.price)} / {p.packSizes?.length ? p.packSizes[0] : 'unit'}
                              </span>
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#FAF7F5] border border-gray-200 text-[#2D3142]">
                                {availLabel} ({stockQty})
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {productsPagination?.totalPages > 1 && (
                    <div className="flex items-center justify-between pt-2 text-xs">
                      <span className="text-[#555A6E]">
                        Page {productsPagination.currentPage} of {productsPagination.totalPages} ({productsPagination.totalRecords} total)
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={!productsPagination.hasPrevPage}
                          onClick={() =>
                            fetchProducts({
                              page: productsPagination.currentPage - 1,
                              limit: 20,
                              category: catalogCategory,
                              search: catalogSearch,
                            })
                          }
                          className="px-3 py-1.5 rounded-xl border border-gray-200 disabled:opacity-40"
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          disabled={!productsPagination.hasNextPage}
                          onClick={() =>
                            fetchProducts({
                              page: productsPagination.currentPage + 1,
                              limit: 20,
                              category: catalogCategory,
                              search: catalogSearch,
                            })
                          }
                          className="px-3 py-1.5 rounded-xl border border-gray-200 disabled:opacity-40"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 6: SALES EXECUTIVE WISHLIST */}
          {activeTab === 'wishlist' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Saved Product Wishlist</h2>
                  <p className="text-xs text-[#555A6E]">Your personal saved SKFF formulations from MongoDB.</p>
                </div>
                <button
                  type="button"
                  onClick={() => fetchWishlist()}
                  className="bg-[#FAF7F5] border border-gray-200 hover:border-amber-600 text-[#2D3142] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Refresh
                </button>
              </div>

              {wishlistLoading ? (
                <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-[#555A6E]">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-700" />
                  <span>Loading wishlist...</span>
                </div>
              ) : wishlistError ? (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between text-xs text-rose-800">
                  <span>{wishlistError}</span>
                  <button type="button" onClick={() => fetchWishlist()} className="font-bold underline">
                    Retry
                  </button>
                </div>
              ) : wishlistProducts.length === 0 ? (
                <div className="text-center py-10 bg-[#FAF7F5] rounded-2xl border border-dashed border-gray-300 text-xs text-[#555A6E]">
                  Your wishlist is empty. Save products from Catalog Lookup or Products pages.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {wishlistProducts.map((p) => (
                    <div key={p.id} className="border border-gray-200 rounded-2xl p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase text-[#D92550]">{p.categoryLabel || p.category}</span>
                        <h4 className="font-bold text-xs text-[#2D3142] truncate">{p.name}</h4>
                        <p className="text-[10px] font-mono text-gray-500">SKU: {p.sku} • {p.availability}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => navigateTo('product-detail', p.id)}
                          className="text-xs font-bold text-[#2D3142] underline"
                        >
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleWishlist(p.id)}
                          className="px-2.5 py-1 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>

      </div>

    </div>
  );
}
