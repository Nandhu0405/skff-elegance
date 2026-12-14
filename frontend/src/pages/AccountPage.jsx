import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { formatCurrency } from '../utils/formatCurrency';
import { ORDER_STATUS_LIST, getOrderStatusBadgeClass } from '../utils/orderMapper';
import OrderTrackingPanel from '../components/OrderTrackingPanel';
import { QuotationsSection, SampleRequestsSection } from '../components/QuotationSampleLists';
import {
  User,
  Package,
  Sparkles,
  FlaskConical,
  Heart,
  MapPin,
  Building2,
  Lock,
  Eye,
  Truck,
  RefreshCw,
  Loader2,
  AlertCircle,
} from 'lucide-react';

export default function AccountPage() {
  const {
    user,
    orders,
    ordersPagination,
    ordersLoading,
    ordersError,
    fetchOrders,
    fetchOrderById,
    fetchOrderTracking,
    quoteRequests,
    sampleRequests,
    wishlistProducts,
    wishlist,
    navigateTo,
    auth,
  } = useApp();
  const [activeTab, setActiveTab] = useState('overview');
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

  // Password Form State
  const [passwordForm, setPasswordForm] = useState({ current: '', new: '', confirm: '' });
  const [passwordMsg, setPasswordMsg] = useState(null);

  const wishlistedProducts = wishlistProducts;
  const isAuthenticated = Boolean(auth?.role);
  const displayName = auth?.currentUser?.name || user.name;
  const displayEmail = auth?.currentUser?.email || user.email;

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
      setDetailErrorById((prev) => ({ ...prev, [orderId]: res.message || 'Unable to load order details.' }));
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
        [orderId]: res.message || 'Unable to load order tracking details.',
      }));
    }
    setTrackingLoadingId(null);
  };

  const handlePasswordSubmit = (e) => {
    e.preventDefault();
    if (passwordForm.new !== passwordForm.confirm) {
      setPasswordMsg('New passwords do not match!');
      return;
    }
    setPasswordMsg('Password changed successfully!');
    setPasswordForm({ current: '', new: '', confirm: '' });
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      
      {/* Account Header */}
      <div className="bg-white border border-[#F0E1E4] rounded-3xl p-6 md:p-8 flex flex-col md:flex-row items-center justify-between gap-6 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-[#FCE7EC] text-[#D92550] flex items-center justify-center font-serif-skff font-bold text-2xl border border-[#F9D5E1]">
            {displayName ? displayName.charAt(0) : 'S'}
          </div>
          <div>
            <h1 className="font-serif-skff text-2xl md:text-3xl font-bold text-[#1F2421]">{displayName}</h1>
            <p className="text-xs text-[#555A6E]">
              {auth?.role ? `${auth.role.replace('_', ' ')} • ` : `${user.companyName} • `}
              {displayEmail}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() =>
              navigateTo(
                auth?.role === 'ADMIN'
                  ? 'admin'
                  : auth?.role === 'SALES_EXECUTIVE'
                  ? 'worker-dashboard'
                  : 'login'
              )
            }
            className="bg-[#FAF7F5] border border-gray-200 hover:border-[#D92550] text-[#2D3142] hover:text-[#D92550] px-4 py-2 rounded-full text-xs font-semibold"
          >
            {auth?.role === 'ADMIN'
              ? 'Open Admin Panel'
              : auth?.role === 'SALES_EXECUTIVE'
              ? 'Open Sales Desk'
              : 'Portal Login'}
          </button>
        </div>
      </div>

      {/* Account Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Navigation Sidebar */}
        <div className="lg:col-span-3 bg-white border border-[#F0E1E4] rounded-3xl p-4 shadow-sm space-y-1">
          {[
            { id: 'overview', label: 'Dashboard Overview', icon: User },
            { id: 'orders', label: `My Orders (${orders.length})`, icon: Package },
            { id: 'quotes', label: `My Quote Requests (${quoteRequests.length})`, icon: Sparkles },
            { id: 'samples', label: `My Sample Requests (${sampleRequests.length})`, icon: FlaskConical },
            { id: 'wishlist', label: `Saved Wishlist (${wishlist.length})`, icon: Heart },
            { id: 'addresses', label: 'Saved Addresses', icon: MapPin },
            { id: 'profile', label: 'Company Info & Profile', icon: Building2 },
            { id: 'password', label: 'Change Password', icon: Lock }
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-xs font-bold transition-all text-left ${
                  isActive
                    ? 'bg-[#FCE7EC] text-[#D92550]'
                    : 'text-[#555A6E] hover:bg-[#FAF7F5] hover:text-[#2D3142]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Main Content Area */}
        <div className="lg:col-span-9 bg-white border border-[#F0E1E4] rounded-3xl p-6 md:p-8 shadow-sm">
          
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Account Overview</h2>

              {/* Quick Stat Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-[#FAF7F5] p-5 rounded-2xl border border-gray-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A90A3] block">Total Orders</span>
                  <span className="font-serif-skff font-bold text-3xl text-[#1F2421] mt-1 block">{orders.length}</span>
                </div>

                <div className="bg-[#FAF7F5] p-5 rounded-2xl border border-gray-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A90A3] block">Active RFQs</span>
                  <span className="font-serif-skff font-bold text-3xl text-[#D92550] mt-1 block">{quoteRequests.length}</span>
                </div>

                <div className="bg-[#FAF7F5] p-5 rounded-2xl border border-gray-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A90A3] block">Saved Products</span>
                  <span className="font-serif-skff font-bold text-3xl text-[#1F2421] mt-1 block">{wishlist.length}</span>
                </div>
              </div>

              {/* Recent Order Preview */}
              <div className="space-y-3">
                <h3 className="font-bold text-sm text-[#2D3142]">Recent Order Activity</h3>
                {orders.length > 0 ? (
                  <div className="border border-gray-200 rounded-2xl p-4 text-xs space-y-2">
                    <div className="flex justify-between items-center font-bold">
                      <span>Order #{orders[0].orderNumber || orders[0].id}</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] ${getOrderStatusBadgeClass(orders[0].status)}`}>
                        {orders[0].status}
                      </span>
                    </div>
                    <p className="text-gray-500">Date: {orders[0].date} • Total: {formatCurrency(orders[0].totalAmount)}</p>
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">No orders placed yet.</p>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: MY ORDERS */}
          {activeTab === 'orders' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">My Orders</h2>
                  <p className="text-xs text-[#555A6E]">
                    Live backend orders, itemized server totals, and shipment tracking history.
                  </p>
                </div>
                {isAuthenticated && (
                  <button
                    type="button"
                    onClick={() => handleFilterOrders(ordersPagination?.currentPage || 1)}
                    className="bg-[#FAF7F5] border border-gray-200 hover:border-[#D92550] text-[#2D3142] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh
                  </button>
                )}
              </div>

              {isAuthenticated && (
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Search by order #, customer, SKU, product..."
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
              )}

              {!isAuthenticated ? (
                <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-8 text-center space-y-3 text-xs">
                  <p className="font-bold text-[#1F2421]">Portal Authentication Required</p>
                  <p className="text-[#555A6E]">Sign in via Portal Login to view your orders and live tracking status.</p>
                  <button
                    type="button"
                    onClick={() => navigateTo('login')}
                    className="bg-[#D92550] text-white px-5 py-2.5 rounded-xl font-bold text-xs"
                  >
                    Go to Portal Login
                  </button>
                </div>
              ) : ordersLoading ? (
                <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-[#555A6E]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#D92550]" />
                  <span>Loading your orders...</span>
                </div>
              ) : ordersError ? (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 flex items-center justify-between gap-3 text-xs text-rose-800">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{ordersError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleFilterOrders(1)}
                    className="font-bold underline"
                  >
                    Retry
                  </button>
                </div>
              ) : orders.length > 0 ? (
                <div className="space-y-4">
                  {orders.map((ord) => {
                    const detailOrder = orderDetailsById[ord.id] || ord;
                    const isDetailOpen = expandedDetailOrderId === ord.id;
                    const isTrackingOpen = expandedTrackingOrderId === ord.id;

                    return (
                      <div key={ord.id} className="border border-gray-200 rounded-2xl p-5 text-xs space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                          <div>
                            <span className="font-bold text-[#2D3142] text-sm">
                              Order #{ord.orderNumber || ord.id}
                            </span>
                            <span className="text-gray-500 block text-[11px]">
                              Placed on {ord.date} • {ord.customerName}
                            </span>
                          </div>
                          <span className={`font-bold px-3 py-1 rounded-full text-[11px] ${getOrderStatusBadgeClass(ord.status)}`}>
                            {ord.status}
                          </span>
                        </div>

                        <div className="space-y-1">
                          {ord.items && ord.items.map((it, i) => (
                            <div key={i} className="flex justify-between text-gray-600">
                              <span>{it.productName || it.name} ({it.packSize || 'Standard'}) x{it.quantity}</span>
                              <span>{formatCurrency(it.lineTotal ?? it.unitPrice * it.quantity)}</span>
                            </div>
                          ))}
                        </div>

                        <div className="border-t pt-2 flex flex-wrap items-center justify-between gap-2 font-bold text-[#2D3142]">
                          <span>Server Total: <span className="text-[#D92550]">{formatCurrency(ord.totalAmount)}</span></span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleToggleOrderDetail(ord.id)}
                              className="px-3 py-1.5 rounded-xl border border-gray-200 bg-[#FAF7F5] hover:border-[#D92550] text-[#2D3142] font-bold inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" /> {isDetailOpen ? 'Hide Details' : 'Order Details'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleLoadOrderTracking(ord.id)}
                              className="px-3 py-1.5 rounded-xl bg-[#FCE7EC] border border-[#F9D5E1] text-[#D92550] font-bold inline-flex items-center gap-1"
                            >
                              <Truck className="w-3.5 h-3.5" /> {isTrackingOpen ? 'Hide Tracking' : 'Track Order'}
                            </button>
                          </div>
                        </div>

                        {isDetailOpen && (
                          <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-4 space-y-2 text-xs">
                            {detailLoadingId === ord.id ? (
                              <span className="text-[#555A6E]">Loading order details...</span>
                            ) : detailErrorById[ord.id] ? (
                              <span className="text-rose-700">{detailErrorById[ord.id]}</span>
                            ) : (
                              <>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <div>
                                    <span className="font-bold text-[#2D3142]">Customer:</span> {detailOrder.customerName}
                                  </div>
                                  <div>
                                    <span className="font-bold text-[#2D3142]">Email:</span> {detailOrder.customerEmail}
                                  </div>
                                  <div>
                                    <span className="font-bold text-[#2D3142]">Phone:</span> {detailOrder.customerPhone}
                                  </div>
                                  <div>
                                    <span className="font-bold text-[#2D3142]">Delivery:</span> {detailOrder.deliveryAddress}
                                  </div>
                                </div>
                                {detailOrder.notes && (
                                  <p className="text-[#555A6E] pt-1">
                                    <span className="font-bold text-[#2D3142]">Notes:</span> {detailOrder.notes}
                                  </p>
                                )}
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
              ) : (
                <p className="text-xs text-gray-500">No orders found matching your criteria.</p>
              )}
            </div>
          )}

          {/* TAB 3: MY QUOTE REQUESTS */}
          {activeTab === 'quotes' && <QuotationsSection mode="USER" accentTheme="rose" />}

          {/* TAB 4: MY SAMPLE REQUESTS */}
          {activeTab === 'samples' && <SampleRequestsSection mode="USER" accentTheme="rose" />}

          {/* TAB 4: WISHLIST */}
          {activeTab === 'wishlist' && (
            <div className="space-y-6">
              <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Saved Wishlist</h2>
              {wishlistedProducts.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {wishlistedProducts.map((p) => (
                    <div key={p.id} className="border p-4 rounded-2xl flex gap-3 items-center">
                      {p.image ? (
                        <img src={p.image} alt={p.name} className="w-16 h-16 object-cover rounded-xl" />
                      ) : (
                        <div className="w-16 h-16 rounded-xl bg-[#FDF6F7] border border-[#F0E1E4] flex items-center justify-center text-[10px] font-bold text-[#8A90A3]">
                          SKFF
                        </div>
                      )}
                      <div>
                        <h4 className="font-bold text-xs">{p.name}</h4>
                        <button
                          onClick={() => navigateTo('product-detail', p.id)}
                          className="text-[#D92550] text-[11px] font-bold underline mt-1"
                        >
                          View Details
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-gray-500">No saved items in wishlist.</p>
              )}
            </div>
          )}

          {/* TAB 5: SAVED ADDRESSES */}
          {activeTab === 'addresses' && (
            <div className="space-y-6">
              <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Saved Addresses</h2>
              {user.savedAddresses.map((addr) => (
                <div key={addr.id} className="border p-4 rounded-2xl space-y-1 text-xs">
                  <span className="font-bold text-[#D92550]">{addr.title}</span>
                  <p>{addr.address}</p>
                  <p>{addr.city}, {addr.state} {addr.postalCode}, {addr.country}</p>
                </div>
              ))}
            </div>
          )}

          {/* TAB 6: PROFILE */}
          {activeTab === 'profile' && (
            <div className="space-y-4 text-xs">
              <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Company Profile</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-[#FAF7F5] p-4 rounded-2xl">
                  <span className="font-bold text-gray-500 block">Contact Name</span>
                  <span className="font-bold text-gray-800">{user.name}</span>
                </div>
                <div className="bg-[#FAF7F5] p-4 rounded-2xl">
                  <span className="font-bold text-gray-500 block">Company Name</span>
                  <span className="font-bold text-gray-800">{user.companyName}</span>
                </div>
                <div className="bg-[#FAF7F5] p-4 rounded-2xl">
                  <span className="font-bold text-gray-500 block">GST / Tax ID</span>
                  <span className="font-bold text-gray-800">{user.gstTaxId}</span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 7: CHANGE PASSWORD */}
          {activeTab === 'password' && (
            <form onSubmit={handlePasswordSubmit} className="space-y-4 max-w-md text-xs">
              <h2 className="font-serif-skff text-2xl font-bold text-[#1F2421]">Change Password</h2>
              {passwordMsg && <p className="text-emerald-600 font-bold">{passwordMsg}</p>}

              <div>
                <label className="block font-bold mb-1">Current Password</label>
                <input
                  type="password"
                  required
                  value={passwordForm.current}
                  onChange={(e) => setPasswordForm({ ...passwordForm, current: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">New Password</label>
                <input
                  type="password"
                  required
                  value={passwordForm.new}
                  onChange={(e) => setPasswordForm({ ...passwordForm, new: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Confirm New Password</label>
                <input
                  type="password"
                  required
                  value={passwordForm.confirm}
                  onChange={(e) => setPasswordForm({ ...passwordForm, confirm: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF7F5] border rounded-xl"
                />
              </div>

              <button type="submit" className="bg-[#D92550] text-white px-6 py-2.5 rounded-full font-bold">
                Update Password
              </button>
            </form>
          )}

        </div>

      </div>

    </div>
  );
}
