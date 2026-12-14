import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { formatCurrency } from '../utils/formatCurrency';
import {
  ORDER_STATUSES,
  ORDER_STATUS_LIST,
  ALLOWED_ORDER_TRANSITIONS,
  getOrderStatusBadgeClass,
} from '../utils/orderMapper';
import OrderTrackingPanel from '../components/OrderTrackingPanel';
import { QuotationsSection, SampleRequestsSection } from '../components/QuotationSampleLists';
import { QUOTATION_STATUSES } from '../utils/quotationSampleMapper';
import { 
  ShieldCheck, 
  Package, 
  ShoppingBag, 
  Sparkles, 
  FlaskConical,
  Users, 
  Plus, 
  Edit3, 
  Trash2, 
  X, 
  AlertCircle,
  LogOut,
  Truck,
  RefreshCw,
  Loader2,
  SlidersHorizontal
} from 'lucide-react';

export default function AdminDashboardPage() {
  const { 
    products, 
    productsPagination,
    productsLoading,
    productsError,
    fetchProducts,
    addProduct, 
    updateProduct, 
    deleteProduct, 
    updateInventoryItem,
    orders, 
    ordersPagination,
    ordersLoading,
    ordersError,
    fetchOrders,
    fetchOrderTracking,
    updateOrderStatus, 
    updateOrderDetails,
    updateOrderTracking,
    quoteRequests, 
    quotationsPagination,
    sampleRequests,
    samplePagination,
    users,
    usersPagination,
    usersLoading,
    usersError,
    fetchUsers,
    registerSalesExecutive,
    auth,
    logoutUser,
    navigateTo
  } = useApp();

  const [activeTab, setActiveTab] = useState('dashboard');
  const [editingProduct, setEditingProduct] = useState(null); // null = off, 'new' or product object
  const [productForm, setProductForm] = useState({
    id: '',
    sku: '',
    name: '',
    category: 'FLAVOURS',
    shortDescription: '',
    image: '',
    price: 150.00,
    stockQuantity: 10,
    availabilityStatus: 'IN_STOCK',
    packSizes: '1 kg Bottle, 5 kg Canister, 25 kg Drum',
    applications: 'Beverages, Bakery'
  });
  const [productFormError, setProductFormError] = useState('');
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [productCategoryFilter, setProductCategoryFilter] = useState('ALL');
  const [editingInventoryProductId, setEditingInventoryProductId] = useState(null);
  const [inventoryForm, setInventoryForm] = useState({
    availabilityStatus: 'IN_STOCK',
    stockQuantity: 0,
  });
  const [inventoryError, setInventoryError] = useState('');
  const [isSavingInventory, setIsSavingInventory] = useState(false);

  // Admin User Management State
  const [showRegisterUserForm, setShowRegisterUserForm] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    name: '',
    email: '',
    username: '',
    password: '',
    title: '',
    phone: '',
    department: '',
  });
  const [registerUserError, setRegisterUserError] = useState('');
  const [isRegisteringUser, setIsRegisteringUser] = useState(false);

  // Admin Order Management UI State
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');
  const [statusSelections, setStatusSelections] = useState({});
  const [statusNotes, setStatusNotes] = useState({});
  const [orderActionError, setOrderActionError] = useState({});
  const [orderActionBusyId, setOrderActionBusyId] = useState(null);

  const [editingOrderId, setEditingOrderId] = useState(null);
  const [orderEditForm, setOrderEditForm] = useState({
    customerName: '',
    customerEmail: '',
    customerPhone: '',
    deliveryAddress: '',
    notes: '',
  });

  const [trackingOrderId, setTrackingOrderId] = useState(null);
  const [trackingByOrderId, setTrackingByOrderId] = useState({});
  const [trackingLoadingId, setTrackingLoadingId] = useState(null);
  const [trackingErrorById, setTrackingErrorById] = useState({});
  const [trackingForm, setTrackingForm] = useState({
    carrier: '',
    trackingNumber: '',
    trackingUrl: '',
    estimatedDeliveryDate: '',
  });

  // Role Security Check Guard
  if (auth?.role !== 'ADMIN') {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center space-y-6">
        <div className="bg-white border border-[#F0E1E4] rounded-3xl p-8 shadow-2xl space-y-4 max-w-md mx-auto">
          <div className="w-16 h-16 rounded-full bg-red-100 text-[#D92550] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Admin Access Required</h2>
          <p className="text-xs text-[#555A6E] leading-relaxed">
            You must be logged in with an Administrator account to access product management, order claiming, worker assignment, and platform metrics.
          </p>
          <div className="pt-2">
            <button
              onClick={() => navigateTo('login')}
              className="bg-[#D92550] hover:bg-[#C11B43] text-white font-bold text-xs uppercase px-6 py-3 rounded-xl shadow-md w-full"
            >
              Go to Portal Login (Admin Access)
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Stats
  const totalProducts = productsPagination?.totalRecords || products.length;
  const totalOrders = ordersPagination?.totalRecords || orders.length;
  const pendingOrders = orders.filter(
    (o) =>
      o.status === ORDER_STATUSES.PENDING ||
      o.status === ORDER_STATUSES.CONFIRMED ||
      o.status === ORDER_STATUSES.PROCESSING
  ).length;
  const pendingQuotes = quoteRequests.filter(
    (q) =>
      q.status === QUOTATION_STATUSES.NEW ||
      q.status === QUOTATION_STATUSES.UNDER_REVIEW
  ).length;
  const totalRevenue = orders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);

  const handleFilterProducts = async (
    nextPage = 1,
    nextCategory = productCategoryFilter,
    nextSearch = productSearch
  ) => {
    await fetchProducts({
      page: nextPage,
      limit: productsPagination?.pageSize || 20,
      category: nextCategory,
      search: nextSearch,
    });
  };

  const handleOpenInventoryEdit = (p) => {
    if (editingInventoryProductId === p.id) {
      setEditingInventoryProductId(null);
      return;
    }
    setInventoryError('');
    setInventoryForm({
      availabilityStatus: p.availabilityStatus || 'AVAILABLE_ON_REQUEST',
      stockQuantity: p.stockQuantity ?? 0,
    });
    setEditingInventoryProductId(p.id);
  };

  const handleSaveInventory = async (e, productId) => {
    e.preventDefault();
    if (isSavingInventory) return;
    setInventoryError('');
    const qty = Number(inventoryForm.stockQuantity);
    if (!Number.isFinite(qty) || qty < 0) {
      setInventoryError('Stock quantity must be a non-negative number.');
      return;
    }
    setIsSavingInventory(true);
    try {
      const res = await updateInventoryItem(productId, {
        availabilityStatus: inventoryForm.availabilityStatus,
        stockQuantity: qty,
      });
      if (!res?.success) {
        setInventoryError(res?.message || 'Failed to update inventory.');
        return;
      }
      setEditingInventoryProductId(null);
    } finally {
      setIsSavingInventory(false);
    }
  };

  const handleRegisterSalesExec = async (e) => {
    e.preventDefault();
    if (isRegisteringUser) return;
    setRegisterUserError('');
    setIsRegisteringUser(true);
    try {
      const res = await registerSalesExecutive(newUserForm);
      if (!res?.success) {
        setRegisterUserError(res?.message || 'Failed to register Sales Executive.');
        return;
      }
      setNewUserForm({
        name: '',
        email: '',
        username: '',
        password: '',
        title: '',
        phone: '',
        department: '',
      });
      setShowRegisterUserForm(false);
      void fetchUsers({ page: 1, limit: usersPagination?.pageSize || 20 });
    } finally {
      setIsRegisteringUser(false);
    }
  };

  const handleFilterOrders = async (nextPage = 1, nextStatus = orderStatusFilter, nextSearch = orderSearch) => {
    await fetchOrders({
      page: nextPage,
      limit: ordersPagination?.pageSize || 20,
      status: nextStatus,
      search: nextSearch,
    });
  };

  const handleAdminStatusUpdate = async (ord) => {
    const nextStatus = statusSelections[ord.id] || ord.status;
    if (!nextStatus || nextStatus === ord.status) {
      setOrderActionError((prev) => ({ ...prev, [ord.id]: 'Select a valid next status transition first.' }));
      return;
    }
    setOrderActionError((prev) => ({ ...prev, [ord.id]: '' }));
    setOrderActionBusyId(ord.id);
    const res = await updateOrderStatus(ord.id, nextStatus, {
      statusNote: statusNotes[ord.id] || '',
    });
    if (res.success) {
      setStatusNotes((prev) => ({ ...prev, [ord.id]: '' }));
      setStatusSelections((prev) => ({ ...prev, [ord.id]: '' }));
      if (trackingOrderId === ord.id) {
        const trackRes = await fetchOrderTracking(ord.id);
        if (trackRes.success && trackRes.tracking) {
          setTrackingByOrderId((prev) => ({ ...prev, [ord.id]: trackRes.tracking }));
        }
      }
    } else {
      setOrderActionError((prev) => ({ ...prev, [ord.id]: res.message || 'Status update failed.' }));
    }
    setOrderActionBusyId(null);
  };

  const handleOpenEditOrder = (ord) => {
    if (editingOrderId === ord.id) {
      setEditingOrderId(null);
      return;
    }
    setOrderActionError((prev) => ({ ...prev, [ord.id]: '' }));
    setOrderEditForm({
      customerName: ord.customerName || '',
      customerEmail: ord.customerEmail || '',
      customerPhone: ord.customerPhone || '',
      deliveryAddress: ord.deliveryAddress || '',
      notes: ord.notes || '',
    });
    setEditingOrderId(ord.id);
  };

  const handleSaveOrderDetails = async (e, ordId) => {
    e.preventDefault();
    setOrderActionError((prev) => ({ ...prev, [ordId]: '' }));
    setOrderActionBusyId(ordId);
    const res = await updateOrderDetails(ordId, orderEditForm);
    if (res.success) {
      setEditingOrderId(null);
    } else {
      setOrderActionError((prev) => ({ ...prev, [ordId]: res.message || 'Order update failed.' }));
    }
    setOrderActionBusyId(null);
  };

  const handleToggleTracking = async (ord, forceRefresh = false) => {
    if (!forceRefresh && trackingOrderId === ord.id) {
      setTrackingOrderId(null);
      return;
    }
    setTrackingOrderId(ord.id);
    setTrackingLoadingId(ord.id);
    setTrackingErrorById((prev) => ({ ...prev, [ord.id]: '' }));
    setTrackingForm({
      carrier: ord.tracking?.carrier || '',
      trackingNumber: ord.tracking?.trackingNumber || '',
      trackingUrl: ord.tracking?.trackingUrl || '',
      estimatedDeliveryDate: ord.tracking?.estimatedDeliveryDate
        ? String(ord.tracking.estimatedDeliveryDate).slice(0, 10)
        : '',
    });
    const res = await fetchOrderTracking(ord.id);
    if (res.success && res.tracking) {
      setTrackingByOrderId((prev) => ({ ...prev, [ord.id]: res.tracking }));
      setTrackingForm({
        carrier: res.tracking.tracking?.carrier || '',
        trackingNumber: res.tracking.tracking?.trackingNumber || '',
        trackingUrl: res.tracking.tracking?.trackingUrl || '',
        estimatedDeliveryDate: res.tracking.tracking?.estimatedDeliveryDate
          ? String(res.tracking.tracking.estimatedDeliveryDate).slice(0, 10)
          : '',
      });
    } else {
      setTrackingErrorById((prev) => ({
        ...prev,
        [ord.id]: res.message || 'Unable to load tracking details.',
      }));
    }
    setTrackingLoadingId(null);
  };

  const handleSaveTracking = async (e, ordId) => {
    e.preventDefault();
    setOrderActionError((prev) => ({ ...prev, [ordId]: '' }));
    setOrderActionBusyId(ordId);
    const payload = {
      carrier: trackingForm.carrier,
      trackingNumber: trackingForm.trackingNumber,
      trackingUrl: trackingForm.trackingUrl,
      estimatedDeliveryDate: trackingForm.estimatedDeliveryDate || null,
    };
    const res = await updateOrderTracking(ordId, payload);
    if (res.success) {
      const trackRes = await fetchOrderTracking(ordId);
      if (trackRes.success && trackRes.tracking) {
        setTrackingByOrderId((prev) => ({ ...prev, [ordId]: trackRes.tracking }));
      }
    } else {
      setOrderActionError((prev) => ({ ...prev, [ordId]: res.message || 'Tracking update failed.' }));
    }
    setOrderActionBusyId(null);
  };

  // Form Handlers
  const handleOpenAddModal = () => {
    setProductFormError('');
    setProductForm({
      id: '',
      sku: `SKFF-${Math.floor(100 + Math.random() * 900)}`,
      name: '',
      category: 'FLAVOURS',
      shortDescription: '',
      image: '',
      price: 150.00,
      stockQuantity: 10,
      availabilityStatus: 'IN_STOCK',
      packSizes: '1 kg Bottle, 5 kg Canister, 25 kg Drum',
      applications: 'Beverages, Bakery'
    });
    setEditingProduct('new');
  };

  const handleOpenEditModal = (p) => {
    setProductFormError('');
    setProductForm({
      id: p.id,
      sku: p.sku || '',
      name: p.productName || p.name || '',
      category: p.category || 'FLAVOURS',
      shortDescription: p.description || p.shortDescription || '',
      image: p.image || '',
      price: p.price ?? 0,
      stockQuantity: p.stockQuantity ?? 0,
      availabilityStatus: p.availabilityStatus || 'AVAILABLE_ON_REQUEST',
      packSizes: Array.isArray(p.packSizes) ? p.packSizes.join(', ') : '',
      applications: Array.isArray(p.applications) ? p.applications.join(', ') : ''
    });
    setEditingProduct(p.id);
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    if (isSavingProduct) return;
    setProductFormError('');
    setIsSavingProduct(true);
    try {
      const formatted = {
        productName: productForm.name,
        sku: productForm.sku,
        category: productForm.category,
        description: productForm.shortDescription,
        image: productForm.image,
        price: parseFloat(productForm.price),
        stockQuantity: parseFloat(productForm.stockQuantity) || 0,
        availabilityStatus: productForm.availabilityStatus,
        packSizes: productForm.packSizes,
        applications: productForm.applications,
      };

      const res =
        editingProduct === 'new'
          ? await addProduct(formatted)
          : await updateProduct(editingProduct, formatted);

      if (!res?.success) {
        setProductFormError(res?.message || 'Failed to save product.');
        return;
      }
      setEditingProduct(null);
    } finally {
      setIsSavingProduct(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      
      {/* Admin Banner */}
      <div className="bg-gradient-to-r from-[#1F2421] via-[#2D3142] to-[#3B3E48] text-white p-6 md:p-8 rounded-3xl shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-amber-400 text-[#1F2421] flex items-center justify-center font-bold">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
              System Administrator Portal
            </span>
            <h1 className="font-serif-skff text-2xl md:text-3xl font-bold">SKFF Management Suite</h1>
            <span className="text-xs text-gray-300 block font-mono">Session: {auth?.currentUser?.name || 'System Administrator'}</span>
          </div>
        </div>

        <button
          onClick={logoutUser}
          className="bg-white/10 hover:bg-white/20 text-white border border-white/30 px-4 py-2 rounded-full text-xs font-bold uppercase tracking-wider flex items-center gap-1.5"
        >
          <LogOut className="w-4 h-4" /> Log Out Admin Session
        </button>
      </div>

      {/* Main Grid: Sidebar + Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Admin Navigation Sidebar */}
        <div className="lg:col-span-3 bg-white border border-[#F0E1E4] rounded-3xl p-4 shadow-sm space-y-1">
          {[
            { id: 'dashboard', label: 'Overview Metrics', icon: ShieldCheck },
            { id: 'products', label: `Products & Inventory (${totalProducts})`, icon: Package },
            { id: 'orders', label: `Order Management (${totalOrders})`, icon: ShoppingBag },
            { id: 'quotes', label: `Quote Requests (${quotationsPagination?.totalRecords || quoteRequests.length})`, icon: Sparkles },
            { id: 'samples', label: `Sample Requests (${samplePagination?.totalRecords || sampleRequests.length})`, icon: FlaskConical },
            { id: 'workers', label: `Portal Users (${usersPagination?.totalRecords || users.length})`, icon: Users }
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-xs font-bold transition-all text-left ${
                  isActive
                    ? 'bg-[#D92550] text-white shadow-xs'
                    : 'text-[#555A6E] hover:bg-[#FAF7F5] hover:text-[#2D3142]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Admin Workspace Panel */}
        <div className="lg:col-span-9 bg-white border border-[#F0E1E4] rounded-3xl p-6 md:p-8 shadow-sm space-y-6">
          
          {/* TAB 1: METRICS DASHBOARD */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Platform Metrics & Overview</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-[#FAF7F5] p-5 rounded-2xl border border-gray-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A90A3] block">Total Catalog Products</span>
                  <span className="font-serif-skff font-bold text-3xl text-[#1F2421] mt-1 block">{totalProducts}</span>
                </div>

                <div className="bg-[#FAF7F5] p-5 rounded-2xl border border-gray-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A90A3] block">Total Orders</span>
                  <span className="font-serif-skff font-bold text-3xl text-[#1F2421] mt-1 block">{totalOrders}</span>
                </div>

                <div className="bg-amber-50 p-5 rounded-2xl border border-amber-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">Pending Action</span>
                  <span className="font-serif-skff font-bold text-3xl text-amber-700 mt-1 block">{pendingOrders}</span>
                </div>

                <div className="bg-[#FDF2F4] p-5 rounded-2xl border border-[#F9D5E1]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#D92550] block">Total B2B Revenue</span>
                  <span className="font-serif-skff font-bold text-3xl text-[#D92550] mt-1 block">{formatCurrency(totalRevenue)}</span>
                </div>
              </div>

              <div className="bg-[#FAF7F5] p-5 rounded-2xl border border-gray-200 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-sm text-[#2D3142]">Quick Administrative Actions</h3>
                  <span className="text-[11px] text-amber-800 font-semibold">
                    Pending RFQs: {pendingQuotes}
                  </span>
                </div>
                <div className="flex flex-wrap gap-3">
                  <button onClick={handleOpenAddModal} className="bg-[#D92550] text-white px-4 py-2 rounded-xl font-bold flex items-center gap-1.5 shadow-xs">
                    <Plus className="w-4 h-4" /> Add New Catalog Product
                  </button>
                  <button onClick={() => setActiveTab('orders')} className="bg-[#2D3142] text-white px-4 py-2 rounded-xl font-bold flex items-center gap-1.5 shadow-xs">
                    <ShoppingBag className="w-4 h-4" /> Manage Customer Orders
                  </button>
                  <button onClick={() => setActiveTab('workers')} className="bg-amber-700 text-white px-4 py-2 rounded-xl font-bold flex items-center gap-1.5 shadow-xs">
                    <Users className="w-4 h-4" /> Portal Users ({usersPagination?.totalRecords || users.length})
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PRODUCTS CRUD & INVENTORY */}
          {activeTab === 'products' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Product Catalog & Inventory</h2>
                  <p className="text-xs text-[#555A6E] mt-0.5">
                    Create/edit catalog products and manage real-time stock quantities and availability status.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleFilterProducts(productsPagination?.currentPage || 1)}
                    className="bg-[#FAF7F5] border border-gray-200 hover:border-[#D92550] text-[#2D3142] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh
                  </button>
                  <button
                    onClick={handleOpenAddModal}
                    className="bg-[#D92550] hover:bg-[#C11B43] text-white px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-xs"
                  >
                    <Plus className="w-4 h-4" /> Add Product
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Search product name or SKU..."
                  className="flex-1 text-xs p-2.5 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
                />
                <select
                  value={productCategoryFilter}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    setProductCategoryFilter(nextCat);
                    void handleFilterProducts(1, nextCat, productSearch);
                  }}
                  className="text-xs p-2.5 bg-[#FAF7F5] border border-gray-200 rounded-xl font-semibold text-[#2D3142]"
                >
                  <option value="ALL">All Categories</option>
                  <option value="FLAVOURS">Flavours</option>
                  <option value="FRAGRANCES">Fragrances</option>
                </select>
                <button
                  type="button"
                  onClick={() => handleFilterProducts(1, productCategoryFilter, productSearch)}
                  className="bg-[#D92550] text-white px-4 py-2 rounded-xl text-xs font-bold"
                >
                  Filter
                </button>
              </div>

              {productsLoading ? (
                <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-[#555A6E]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#D92550]" />
                  <span>Loading catalog & inventory...</span>
                </div>
              ) : productsError ? (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-rose-800">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{productsError}</span>
                  </div>
                  <button type="button" onClick={() => handleFilterProducts(1)} className="font-bold underline">
                    Retry
                  </button>
                </div>
              ) : products.length === 0 ? (
                <div className="bg-[#FAF7F5] border border-dashed border-gray-300 rounded-2xl p-10 text-center text-xs text-[#555A6E]">
                  No products found matching your search or category filter.
                </div>
              ) : (
                <>
                  {/* Products & Inventory Table */}
                  <div className="overflow-x-auto border border-gray-200 rounded-2xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FAF7F5] text-gray-700 font-bold border-b border-gray-200 uppercase text-[10px] tracking-wider">
                        <tr>
                          <th className="p-3">Product</th>
                          <th className="p-3">SKU / Code</th>
                          <th className="p-3">Category</th>
                          <th className="p-3">Price</th>
                          <th className="p-3">Inventory Status & Stock</th>
                          <th className="p-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {products.map((p) => (
                          <React.Fragment key={p.id}>
                            <tr className="hover:bg-gray-50">
                              <td className="p-3 font-bold text-[#2D3142] flex items-center gap-2">
                                {p.image ? (
                                  <img src={p.image} alt={p.name} className="w-8 h-8 rounded object-cover" />
                                ) : (
                                  <div className="w-8 h-8 rounded bg-[#FAF7F5] border border-gray-200 flex items-center justify-center">
                                    <Package className="w-4 h-4 text-[#D92550]/50" />
                                  </div>
                                )}
                                <span className="line-clamp-1">{p.name}</span>
                              </td>
                              <td className="p-3 font-mono text-gray-500">{p.sku}</td>
                              <td className="p-3">
                                <span className="bg-[#FCE7EC] text-[#D92550] px-2 py-0.5 rounded font-bold text-[10px]">
                                  {p.categoryLabel || p.category}
                                </span>
                              </td>
                              <td className="p-3">
                                <span className="font-bold text-[#D92550]">{formatCurrency(p.price)}</span>
                              </td>
                              <td className="p-3 text-gray-600">
                                <span className="font-semibold">{p.availability}</span> ({p.stockQuantity ?? 0})
                              </td>
                              <td className="p-3 text-right space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenInventoryEdit(p)}
                                  title="Update Inventory"
                                  className="p-1.5 text-amber-700 hover:bg-amber-50 rounded"
                                >
                                  <SlidersHorizontal className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditModal(p)}
                                  title="Edit Product"
                                  className="p-1.5 text-blue-600 hover:bg-blue-50 rounded"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void deleteProduct(p.id)}
                                  title="Delete Product"
                                  className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                            {editingInventoryProductId === p.id && (
                              <tr className="bg-[#FAF7F5]">
                                <td colSpan={6} className="p-3">
                                  <form
                                    onSubmit={(e) => handleSaveInventory(e, p.id)}
                                    className="flex flex-wrap items-center gap-3 text-xs"
                                  >
                                    <span className="font-bold text-[#1F2421]">Inventory ({p.sku}):</span>
                                    <select
                                      value={inventoryForm.availabilityStatus}
                                      onChange={(e) => {
                                        const nextStatus = e.target.value;
                                        setInventoryForm((prev) => ({
                                          availabilityStatus: nextStatus,
                                          stockQuantity:
                                            nextStatus === 'IN_STOCK'
                                              ? Math.max(1, Number(prev.stockQuantity) || 1)
                                              : 0,
                                        }));
                                      }}
                                      className="bg-white border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                                    >
                                      <option value="IN_STOCK">IN_STOCK</option>
                                      <option value="AVAILABLE_ON_REQUEST">AVAILABLE_ON_REQUEST</option>
                                      <option value="OUT_OF_STOCK">OUT_OF_STOCK</option>
                                    </select>
                                    <input
                                      type="number"
                                      min="0"
                                      step="1"
                                      required
                                      value={inventoryForm.stockQuantity}
                                      onChange={(e) => {
                                        const nextQty = Number(e.target.value);
                                        setInventoryForm((prev) => ({
                                          stockQuantity: e.target.value,
                                          availabilityStatus:
                                            Number.isFinite(nextQty) && nextQty > 0
                                              ? 'IN_STOCK'
                                              : prev.availabilityStatus === 'IN_STOCK'
                                              ? 'AVAILABLE_ON_REQUEST'
                                              : prev.availabilityStatus,
                                        }));
                                      }}
                                      className="w-24 bg-white border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-bold"
                                    />
                                    <button
                                      type="submit"
                                      disabled={isSavingInventory}
                                      className="bg-[#D92550] text-white px-3.5 py-1.5 rounded-lg font-bold disabled:opacity-50"
                                    >
                                      {isSavingInventory ? 'Saving...' : 'Save Stock'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingInventoryProductId(null)}
                                      className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white font-bold"
                                    >
                                      Cancel
                                    </button>
                                    {inventoryError && (
                                      <span className="text-rose-700 font-semibold">{inventoryError}</span>
                                    )}
                                  </form>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {productsPagination?.totalPages > 1 && (
                    <div className="flex items-center justify-between pt-1 text-xs">
                      <span className="text-[#555A6E]">
                        Page {productsPagination.currentPage} of {productsPagination.totalPages} ({productsPagination.totalRecords} total)
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={!productsPagination.hasPrevPage}
                          onClick={() => handleFilterProducts(productsPagination.currentPage - 1)}
                          className="px-3 py-1.5 rounded-xl border border-gray-200 disabled:opacity-40"
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          disabled={!productsPagination.hasNextPage}
                          onClick={() => handleFilterProducts(productsPagination.currentPage + 1)}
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

          {/* TAB 3: ORDERS MANAGEMENT & WORKFLOW */}
          {activeTab === 'orders' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Order Management, Status & Tracking</h2>
                  <p className="text-xs text-[#555A6E] mt-0.5">
                    Manage customer order transitions, inventory-validated confirmation, details, and courier tracking.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleFilterOrders(ordersPagination?.currentPage || 1)}
                  className="bg-[#FAF7F5] border border-gray-200 hover:border-[#D92550] text-[#2D3142] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Refresh Orders
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search order #, customer, email, SKU..."
                  className="flex-1 text-xs p-2.5 bg-[#FAF7F5] border border-gray-200 rounded-xl focus:outline-none focus:border-[#D92550]"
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
                  className="bg-[#D92550] text-white px-4 py-2 rounded-xl text-xs font-bold"
                >
                  Filter
                </button>
              </div>

              {ordersLoading ? (
                <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-[#555A6E]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#D92550]" />
                  <span>Loading orders from backend...</span>
                </div>
              ) : ordersError ? (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-rose-800">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{ordersError}</span>
                  </div>
                  <button type="button" onClick={() => handleFilterOrders(1)} className="font-bold underline">
                    Retry
                  </button>
                </div>
              ) : orders.length === 0 ? (
                <div className="bg-[#FAF7F5] border border-dashed border-gray-300 rounded-2xl p-10 text-center text-xs text-[#555A6E]">
                  No orders found matching your filter.
                </div>
              ) : (
                <div className="space-y-4">
                  {orders.map((ord) => {
                    const allowedNext = ALLOWED_ORDER_TRANSITIONS[ord.status] || [];
                    const selectedNext = statusSelections[ord.id] || '';
                    const isTerminal =
                      ord.status === ORDER_STATUSES.DELIVERED ||
                      ord.status === ORDER_STATUSES.CANCELLED;
                    const isCancelled = ord.status === ORDER_STATUSES.CANCELLED;
                    const isBusy = orderActionBusyId === ord.id;

                    return (
                      <div key={ord.id} className="border border-gray-200 rounded-2xl p-5 text-xs space-y-4 hover:border-gray-300 transition-colors">
                        {/* Top Row: Order Number, Client Name, Status Badge */}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-[#2D3142] text-sm">Order #{ord.orderNumber || ord.id}</span>
                              <span className="text-[10px] text-gray-400 font-mono">Date: {ord.date}</span>
                            </div>
                            <span className="text-gray-600 block font-medium mt-0.5">
                              Customer: <strong>{ord.customerName}</strong> ({ord.customerEmail} • {ord.customerPhone})
                            </span>
                            <span className="text-[11px] text-gray-500 block mt-0.5">
                              Delivery: {ord.deliveryAddress}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`px-3 py-1 rounded-full font-bold text-[11px] ${getOrderStatusBadgeClass(ord.status)}`}>
                              {ord.status}
                            </span>
                            <button
                              type="button"
                              disabled={isTerminal}
                              onClick={() => handleOpenEditOrder(ord)}
                              className="px-3 py-1.5 rounded-xl border border-gray-200 bg-[#FAF7F5] hover:border-[#D92550] font-bold text-xs text-[#2D3142] disabled:opacity-40 inline-flex items-center gap-1"
                            >
                              <Edit3 className="w-3.5 h-3.5" /> {editingOrderId === ord.id ? 'Close Edit' : 'Edit Details'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleTracking(ord)}
                              className="px-3 py-1.5 rounded-xl bg-[#FCE7EC] border border-[#F9D5E1] font-bold text-xs text-[#D92550] inline-flex items-center gap-1"
                            >
                              <Truck className="w-3.5 h-3.5" /> {trackingOrderId === ord.id ? 'Hide Tracking' : 'Tracking'}
                            </button>
                          </div>
                        </div>

                        {/* Admin Status Transition Controls (PATCH /api/orders/:id/status) */}
                        <div className="bg-[#FAF7F5] p-3.5 rounded-xl border border-gray-200 space-y-2">
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <span className="font-bold text-gray-700 shrink-0">Transition Status:</span>
                            <select
                              disabled={isBusy || allowedNext.length === 0}
                              value={selectedNext}
                              onChange={(e) =>
                                setStatusSelections((prev) => ({ ...prev, [ord.id]: e.target.value }))
                              }
                              className="bg-white border border-[#D92550] rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#D92550] disabled:opacity-50"
                            >
                              <option value="">
                                {allowedNext.length ? `-- Keep ${ord.status} --` : `${ord.status} (Terminal)`}
                              </option>
                              {allowedNext.map((nextSt) => (
                                <option key={nextSt} value={nextSt}>
                                  Move to {nextSt}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              disabled={isBusy || allowedNext.length === 0}
                              value={statusNotes[ord.id] || ''}
                              onChange={(e) =>
                                setStatusNotes((prev) => ({ ...prev, [ord.id]: e.target.value }))
                              }
                              placeholder="Optional status note (e.g. Dispatched via DHL)"
                              className="flex-1 bg-white border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs disabled:opacity-50"
                            />
                            <button
                              type="button"
                              disabled={isBusy || !selectedNext}
                              onClick={() => handleAdminStatusUpdate(ord)}
                              className="bg-[#D92550] hover:bg-[#C11B43] text-white px-4 py-1.5 rounded-lg font-bold text-xs disabled:opacity-40"
                            >
                              {isBusy ? 'Saving...' : 'Apply Status'}
                            </button>
                          </div>
                        </div>

                        {orderActionError[ord.id] && (
                          <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-rose-800 flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            <span>{orderActionError[ord.id]}</span>
                          </div>
                        )}

                        {/* Edit Order Details Form (PUT /api/orders/:id) */}
                        {editingOrderId === ord.id && (
                          <form
                            onSubmit={(e) => handleSaveOrderDetails(e, ord.id)}
                            className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-4 space-y-3"
                          >
                            <span className="font-bold text-[#1F2421] block">Edit Customer & Delivery Details</span>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <input
                                type="text"
                                required
                                value={orderEditForm.customerName}
                                onChange={(e) => setOrderEditForm({ ...orderEditForm, customerName: e.target.value })}
                                placeholder="Customer Name"
                                className="bg-white border border-gray-300 rounded-xl p-2 text-xs"
                              />
                              <input
                                type="email"
                                required
                                value={orderEditForm.customerEmail}
                                onChange={(e) => setOrderEditForm({ ...orderEditForm, customerEmail: e.target.value })}
                                placeholder="Customer Email"
                                className="bg-white border border-gray-300 rounded-xl p-2 text-xs"
                              />
                              <input
                                type="text"
                                required
                                value={orderEditForm.customerPhone}
                                onChange={(e) => setOrderEditForm({ ...orderEditForm, customerPhone: e.target.value })}
                                placeholder="Customer Phone"
                                className="bg-white border border-gray-300 rounded-xl p-2 text-xs"
                              />
                              <input
                                type="text"
                                required
                                value={orderEditForm.deliveryAddress}
                                onChange={(e) => setOrderEditForm({ ...orderEditForm, deliveryAddress: e.target.value })}
                                placeholder="Delivery Address"
                                className="bg-white border border-gray-300 rounded-xl p-2 text-xs"
                              />
                            </div>
                            <textarea
                              rows={2}
                              value={orderEditForm.notes}
                              onChange={(e) => setOrderEditForm({ ...orderEditForm, notes: e.target.value })}
                              placeholder="Order notes"
                              className="w-full bg-white border border-gray-300 rounded-xl p-2 text-xs"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingOrderId(null)}
                                className="px-4 py-1.5 rounded-xl border border-gray-300 text-xs font-bold"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={isBusy}
                                className="px-4 py-1.5 rounded-xl bg-[#D92550] text-white text-xs font-bold disabled:opacity-50"
                              >
                                Save Order Details
                              </button>
                            </div>
                          </form>
                        )}

                        {/* Tracking Viewer + Admin Courier Update Form */}
                        {trackingOrderId === ord.id && (
                          <div className="space-y-3">
                            <OrderTrackingPanel
                              trackingData={trackingByOrderId[ord.id]}
                              loading={trackingLoadingId === ord.id}
                              error={trackingErrorById[ord.id]}
                              onRefresh={() => handleToggleTracking(ord, true)}
                            />
                            {!isCancelled && (
                              <form
                                onSubmit={(e) => handleSaveTracking(e, ord.id)}
                                className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3"
                              >
                                <span className="font-bold text-[#1F2421] block">Update Shipment Tracking (Admin)</span>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <input
                                    type="text"
                                    value={trackingForm.carrier}
                                    onChange={(e) => setTrackingForm({ ...trackingForm, carrier: e.target.value })}
                                    placeholder="Courier Carrier (e.g. DHL Express)"
                                    className="bg-[#FAF7F5] border border-gray-300 rounded-xl p-2 text-xs"
                                  />
                                  <input
                                    type="text"
                                    value={trackingForm.trackingNumber}
                                    onChange={(e) => setTrackingForm({ ...trackingForm, trackingNumber: e.target.value })}
                                    placeholder="Tracking / AWB Number"
                                    className="bg-[#FAF7F5] border border-gray-300 rounded-xl p-2 text-xs"
                                  />
                                  <input
                                    type="url"
                                    value={trackingForm.trackingUrl}
                                    onChange={(e) => setTrackingForm({ ...trackingForm, trackingUrl: e.target.value })}
                                    placeholder="Tracking URL (https://...)"
                                    className="bg-[#FAF7F5] border border-gray-300 rounded-xl p-2 text-xs"
                                  />
                                  <input
                                    type="date"
                                    value={trackingForm.estimatedDeliveryDate}
                                    onChange={(e) =>
                                      setTrackingForm({ ...trackingForm, estimatedDeliveryDate: e.target.value })
                                    }
                                    className="bg-[#FAF7F5] border border-gray-300 rounded-xl p-2 text-xs"
                                  />
                                </div>
                                <div className="flex justify-end">
                                  <button
                                    type="submit"
                                    disabled={isBusy}
                                    className="px-4 py-1.5 rounded-xl bg-[#2D3142] text-white text-xs font-bold disabled:opacity-50"
                                  >
                                    Save Tracking Info
                                  </button>
                                </div>
                              </form>
                            )}
                          </div>
                        )}

                        {/* Items & Requirements details */}
                        <div className="space-y-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block">Ordered Items:</span>
                          <div className="space-y-1">
                            {ord.items.map((it, idx) => (
                              <div key={idx} className="flex justify-between items-center text-xs text-[#2D3142] bg-white p-2 rounded-lg border border-gray-100">
                                <span>• {it.productName || it.name} ({it.packSize || 'Standard'}) x {it.quantity}</span>
                                <span className="font-bold text-[#D92550]">{formatCurrency(it.lineTotal ?? it.unitPrice * it.quantity)}</span>
                              </div>
                            ))}
                          </div>
                        </div>

                        {ord.notes && (
                          <div className="text-gray-700 bg-amber-50/60 p-2.5 rounded-xl border border-amber-200 font-mono text-[11px]">
                            <strong>Client Requirements / Notes:</strong> "{ord.notes}"
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between pt-2 border-t text-[11px] text-gray-500">
                          <span>
                            Created By: <strong>{ord.createdByName || 'Portal User'}</strong> ({ord.createdByRole || 'PORTAL'})
                          </span>
                          <span className="font-bold text-[#D92550] text-sm">Server Total: {formatCurrency(ord.totalAmount)}</span>
                        </div>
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

          {/* TAB 4: QUOTE MANAGEMENT */}
          {activeTab === 'quotes' && <QuotationsSection mode="ADMIN" accentTheme="rose" />}

          {/* TAB 5: SAMPLE REQUEST MANAGEMENT */}
          {activeTab === 'samples' && <SampleRequestsSection mode="ADMIN" accentTheme="rose" />}

          {/* TAB 6: PORTAL USERS & SALES STAFF MANAGEMENT */}
          {activeTab === 'workers' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Portal Users & Sales Executives</h2>
                  <p className="text-xs text-[#555A6E] mt-0.5">
                    Live MongoDB portal user accounts and Admin-only Sales Executive registration.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fetchUsers({ page: usersPagination?.currentPage || 1, limit: 20 })}
                    className="bg-[#FAF7F5] border border-gray-200 hover:border-[#D92550] text-[#2D3142] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRegisterUserError('');
                      setShowRegisterUserForm((prev) => !prev);
                    }}
                    className="bg-[#D92550] hover:bg-[#C11B43] text-white px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {showRegisterUserForm ? 'Close Form' : 'Register Sales Executive'}
                  </button>
                </div>
              </div>

              {showRegisterUserForm && (
                <form
                  onSubmit={handleRegisterSalesExec}
                  className="bg-[#FAF7F5] border border-[#F0E1E4] rounded-2xl p-5 space-y-4 text-xs"
                >
                  <h3 className="font-bold text-sm text-[#1F2421]">
                    Create New Sales Executive Account
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={newUserForm.name}
                      onChange={(e) => setNewUserForm({ ...newUserForm, name: e.target.value })}
                      placeholder="Full Name *"
                      className="bg-white border border-gray-300 rounded-xl p-2.5"
                    />
                    <input
                      type="email"
                      required
                      value={newUserForm.email}
                      onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                      placeholder="Work Email *"
                      className="bg-white border border-gray-300 rounded-xl p-2.5"
                    />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newUserForm.password}
                      onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                      placeholder="Password (min 8 chars) *"
                      className="bg-white border border-gray-300 rounded-xl p-2.5"
                    />
                    <input
                      type="text"
                      value={newUserForm.username}
                      onChange={(e) => setNewUserForm({ ...newUserForm, username: e.target.value })}
                      placeholder="Username (Optional)"
                      className="bg-white border border-gray-300 rounded-xl p-2.5"
                    />
                    <input
                      type="text"
                      value={newUserForm.title}
                      onChange={(e) => setNewUserForm({ ...newUserForm, title: e.target.value })}
                      placeholder="Title (e.g. Regional Sales Executive)"
                      className="bg-white border border-gray-300 rounded-xl p-2.5"
                    />
                    <input
                      type="text"
                      value={newUserForm.department}
                      onChange={(e) => setNewUserForm({ ...newUserForm, department: e.target.value })}
                      placeholder="Department (e.g. B2B Flavours)"
                      className="bg-white border border-gray-300 rounded-xl p-2.5"
                    />
                    <input
                      type="tel"
                      value={newUserForm.phone}
                      onChange={(e) => setNewUserForm({ ...newUserForm, phone: e.target.value })}
                      placeholder="Phone (Optional)"
                      className="bg-white border border-gray-300 rounded-xl p-2.5 sm:col-span-2"
                    />
                  </div>
                  {registerUserError && (
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-rose-800 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{registerUserError}</span>
                    </div>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowRegisterUserForm(false)}
                      className="px-4 py-2 rounded-xl border border-gray-300 bg-white font-bold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isRegisteringUser}
                      className="px-5 py-2 rounded-xl bg-[#D92550] text-white font-bold disabled:opacity-50"
                    >
                      {isRegisteringUser ? 'Creating...' : 'Create Sales Executive'}
                    </button>
                  </div>
                </form>
              )}

              {usersLoading ? (
                <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-[#555A6E]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#D92550]" />
                  <span>Loading portal users...</span>
                </div>
              ) : usersError ? (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-rose-800">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{usersError}</span>
                  </div>
                  <button type="button" onClick={() => fetchUsers({ page: 1, limit: 20 })} className="font-bold underline">
                    Retry
                  </button>
                </div>
              ) : users.length === 0 ? (
                <div className="bg-[#FAF7F5] border border-dashed border-gray-300 rounded-2xl p-10 text-center text-xs text-[#555A6E]">
                  No portal user accounts found.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {users.map((u) => (
                      <div key={u.id} className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-5 space-y-3">
                        <div className="flex items-center justify-between border-b pb-3">
                          <div>
                            <span className="font-bold text-[#2D3142] text-base block">{u.name}</span>
                            <span className="text-xs text-amber-800 font-semibold">
                              {u.title || (u.role === 'ADMIN' ? 'System Administrator' : 'Sales Executive')}
                            </span>
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                              u.role === 'ADMIN'
                                ? 'bg-[#FCE7EC] text-[#D92550] border-[#F9D5E1]'
                                : 'bg-amber-100 text-amber-900 border-amber-300'
                            }`}
                          >
                            {u.role}
                          </span>
                        </div>

                        <div className="text-xs text-gray-600 space-y-1 font-mono">
                          {u.username && <p><strong>Username:</strong> {u.username}</p>}
                          <p><strong>Email:</strong> {u.email}</p>
                          {u.phone && <p><strong>Phone:</strong> {u.phone}</p>}
                          {u.department && <p><strong>Department:</strong> {u.department}</p>}
                        </div>

                        <div className="pt-2 border-t flex items-center justify-between text-xs">
                          <span className="text-gray-500 font-semibold">Account Status:</span>
                          <span
                            className={`px-3 py-0.5 rounded-full font-bold ${
                              u.isActive !== false
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {u.isActive !== false ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {usersPagination?.totalPages > 1 && (
                    <div className="flex items-center justify-between pt-2 text-xs">
                      <span className="text-[#555A6E]">
                        Page {usersPagination.currentPage} of {usersPagination.totalPages} ({usersPagination.totalRecords} total)
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={!usersPagination.hasPrevPage}
                          onClick={() => fetchUsers({ page: usersPagination.currentPage - 1, limit: 20 })}
                          className="px-3 py-1.5 rounded-xl border border-gray-200 disabled:opacity-40"
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          disabled={!usersPagination.hasNextPage}
                          onClick={() => fetchUsers({ page: usersPagination.currentPage + 1, limit: 20 })}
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

        </div>

      </div>

      {/* EDIT / ADD PRODUCT MODAL */}
      {editingProduct !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white border border-gray-200 w-full max-w-2xl rounded-3xl shadow-2xl p-6 overflow-y-auto max-h-[90vh] space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <h3 className="font-serif-skff font-bold text-2xl text-[#1F2421]">
                {editingProduct === 'new' ? 'Add New Product' : 'Edit Product'}
              </h3>
              <button onClick={() => setEditingProduct(null)} className="p-1 text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            {productFormError && (
              <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-xl text-xs">
                {productFormError}
              </div>
            )}

            <form onSubmit={handleSaveProduct} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold mb-1">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={productForm.name}
                    onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">SKU / Code *</label>
                  <input
                    type="text"
                    required
                    value={productForm.sku}
                    onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">Category *</label>
                  <select
                    value={productForm.category}
                    onChange={(e) => setProductForm({ ...productForm, category: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                  >
                    <option value="FLAVOURS">Flavours</option>
                    <option value="FRAGRANCES">Fragrances</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1">Unit Price (₹ INR) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={productForm.price}
                    onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">Availability Status</label>
                  <select
                    value={productForm.availabilityStatus}
                    onChange={(e) => setProductForm({ ...productForm, availabilityStatus: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                  >
                    <option value="IN_STOCK">In Stock (IN_STOCK)</option>
                    <option value="AVAILABLE_ON_REQUEST">Available on Request</option>
                    <option value="OUT_OF_STOCK">Out of Stock</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1">Stock Quantity</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={productForm.stockQuantity}
                    onChange={(e) => setProductForm({ ...productForm, stockQuantity: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">Image URL (Optional HTTP/HTTPS)</label>
                <input
                  type="url"
                  value={productForm.image}
                  onChange={(e) => setProductForm({ ...productForm, image: e.target.value })}
                  placeholder="https://example.com/product.jpg"
                  className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Description *</label>
                <textarea
                  rows={2}
                  required
                  value={productForm.shortDescription}
                  onChange={(e) => setProductForm({ ...productForm, shortDescription: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold mb-1">Pack Sizes (Comma separated)</label>
                  <input
                    type="text"
                    value={productForm.packSizes}
                    onChange={(e) => setProductForm({ ...productForm, packSizes: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Applications (Comma separated)</label>
                  <input
                    type="text"
                    value={productForm.applications}
                    onChange={(e) => setProductForm({ ...productForm, applications: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setEditingProduct(null)} className="px-4 py-2 border rounded-full font-bold">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingProduct}
                  className="bg-[#D92550] text-white px-6 py-2 rounded-full font-bold disabled:opacity-60"
                >
                  {isSavingProduct ? 'Saving...' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
