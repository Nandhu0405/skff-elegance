import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  apiGet,
  apiPost,
  apiPut,
  apiPatch,
  apiDelete,
  getAuthToken,
  setAuthToken,
  clearAuthToken,
  setUnauthorizedHandler,
} from '../utils/api';
import {
  mapBackendProduct,
  mapAvailabilityLabel,
  mapFrontendCategoryToBackend,
  toBackendProductPayload,
} from '../utils/productMapper';
import {
  mapBackendOrder,
  mapBackendTracking,
  toBackendCreateOrderPayload,
  ORDER_STATUSES,
} from '../utils/orderMapper';
import {
  mapBackendQuotation,
  mapBackendSampleRequest,
  toBackendCreateQuotationPayload,
  toBackendCreateSamplePayload,
  QUOTATION_STATUSES,
} from '../utils/quotationSampleMapper';

const AppContext = createContext();
const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;

export function isMongoObjectId(value) {
  return typeof value === 'string' && OBJECT_ID_REGEX.test(value.trim());
}

export function extractWishlistState(res, catalogProducts = []) {
  const items = Array.isArray(res?.wishlist?.items) ? res.wishlist.items : [];
  const catalogById = new Map(catalogProducts.map((p) => [String(p.id || p._id), p]));
  const ids = [];
  const mappedProducts = [];

  for (const entry of items) {
    const rawProduct = entry?.product;
    if (!rawProduct) continue;

    if (typeof rawProduct === 'string') {
      if (isMongoObjectId(rawProduct) && !ids.includes(rawProduct)) {
        ids.push(rawProduct);
        const match = catalogById.get(rawProduct);
        if (match) mappedProducts.push(match);
      }
      continue;
    }

    const mapped = mapBackendProduct(rawProduct);
    if (!mapped || !mapped.id) continue;
    const idStr = String(mapped.id);
    if (!ids.includes(idStr)) {
      ids.push(idStr);
      const catalogMatch = catalogById.get(idStr);
      mappedProducts.push(
        !mapped.hasPrice && catalogMatch?.hasPrice
          ? { ...mapped, price: catalogMatch.price, hasPrice: true }
          : mapped
      );
    }
  }

  return { ids, products: mappedProducts };
}

export function normalizePortalRole(role) {
  if (!role || typeof role !== 'string') return null;
  const cleaned = role.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (cleaned === 'ADMIN') return 'ADMIN';
  if (cleaned === 'SALES_EXECUTIVE' || cleaned === 'WORKER' || cleaned === 'SALES_MANAGER') {
    return 'SALES_EXECUTIVE';
  }
  return null;
}

export function AppProvider({ children }) {
  // Navigation & View Routing State
  const [currentPage, setCurrentPage] = useState('home');
  const [selectedProductId, setSelectedProductId] = useState(null);

  // Search & Filter Global State
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [subCategoryFilter, setSubCategoryFilter] = useState('ALL');

  // Catalog State (Backed by Express /api/products — no mock fallback)
  const [products, setProducts] = useState([]);
  const [productsPagination, setProductsPagination] = useState({
    totalRecords: 0,
    currentPage: 1,
    pageSize: 20,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsError, setProductsError] = useState(null);

  // Portal Users State (Admin-only via Express /api/auth/users — never uses mock fallback)
  const [users, setUsers] = useState([]);
  const [usersPagination, setUsersPagination] = useState({
    totalRecords: 0,
    currentPage: 1,
    pageSize: 20,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState(null);

  // Inventory State (Backed by Express /api/inventory — never uses mock fallback)
  const [inventory, setInventory] = useState([]);
  const [inventoryPagination, setInventoryPagination] = useState({
    totalRecords: 0,
    currentPage: 1,
    pageSize: 20,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventoryError, setInventoryError] = useState(null);

  // Dual-Role Authentication Session State
  const [auth, setAuth] = useState(() => {
    const token = getAuthToken();
    if (!token) {
      localStorage.removeItem('skff_auth');
      return { currentUser: null, role: null };
    }
    const saved = localStorage.getItem('skff_auth');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const normalizedRole = normalizePortalRole(parsed?.role || parsed?.currentUser?.role);
        if (parsed?.currentUser && normalizedRole) {
          return {
            currentUser: { ...parsed.currentUser, role: normalizedRole },
            role: normalizedRole,
          };
        }
      } catch (e) {
        console.error(e);
      }
    }
    return { currentUser: null, role: null };
  });
  const [authLoading, setAuthLoading] = useState(() => Boolean(getAuthToken()));

  // Cart State (Persisted locally, strictly separate from wishlist & using MongoDB product IDs only)
  const [cart, setCart] = useState(() => {
    const saved = localStorage.getItem('skff_cart');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((item) => isMongoObjectId(String(item?.id || item?._id || '')));
        }
      } catch (e) {
        console.error('Error parsing stored cart:', e);
      }
    }
    return [];
  });

  // Wishlist State (Backed by Express /api/wishlist — never uses mock fallback)
  const [wishlist, setWishlist] = useState([]);
  const [wishlistProducts, setWishlistProducts] = useState([]);
  const [wishlistLoading, setWishlistLoading] = useState(false);
  const [wishlistError, setWishlistError] = useState(null);

  // Orders State (Backed by Express /api/orders — never uses mock fallback)
  const [orders, setOrders] = useState([]);
  const [ordersPagination, setOrdersPagination] = useState({
    totalRecords: 0,
    currentPage: 1,
    pageSize: 20,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState(null);

  // Quote Requests State (Backed by Express /api/quotations — never uses mock fallback)
  const [quoteRequests, setQuoteRequests] = useState([]);
  const [quotationsPagination, setQuotationsPagination] = useState({
    totalRecords: 0,
    currentPage: 1,
    pageSize: 20,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [quotationsLoading, setQuotationsLoading] = useState(false);
  const [quotationsError, setQuotationsError] = useState(null);

  // Sample Requests State (Backed by Express /api/sample-requests — never uses mock fallback)
  const [sampleRequests, setSampleRequests] = useState([]);
  const [samplePagination, setSamplePagination] = useState({
    totalRecords: 0,
    currentPage: 1,
    pageSize: 20,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [samplesLoading, setSamplesLoading] = useState(false);
  const [samplesError, setSamplesError] = useState(null);

  // Active User Profile (UI profile fallback for non-portal form fields)
  const [user, setUser] = useState({
    name: '',
    companyName: '',
    email: '',
    phone: '',
    gstTaxId: '',
    isLoggedIn: false,
    savedAddresses: [],
  });

  // Legacy boolean mode for compatibility
  const [isAdminMode, setIsAdminMode] = useState(auth?.role === 'ADMIN');

  // RFQ / Sample Modal Controller
  const [rfqModal, setRfqModal] = useState({
    isOpen: false,
    presetProduct: null,
    mode: 'QUOTE',
  });

  // Recent Completed Order/Quote for Confirmation Screen
  const [latestTransaction, setLatestTransaction] = useState(null);

  // Notifications / Toast
  const [toastMessage, setToastMessage] = useState(null);

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  }, []);

  // Routing Handler
  const navigateTo = useCallback((page, productId = null) => {
    setCurrentPage(page);
    if (productId) {
      setSelectedProductId(productId);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Sync legitimate local preferences (cart & verified auth summary) and purge legacy mock storage
  useEffect(() => {
    localStorage.setItem('skff_cart', JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    localStorage.removeItem('skff_wishlist');
    localStorage.removeItem('skff_orders');
    localStorage.removeItem('skff_quotes');
    localStorage.removeItem('skff_workers');
  }, []);

  useEffect(() => {
    if (auth?.currentUser && auth?.role) {
      localStorage.setItem('skff_auth', JSON.stringify(auth));
    } else {
      localStorage.removeItem('skff_auth');
    }
    setIsAdminMode(auth?.role === 'ADMIN');
  }, [auth]);

  // Verify persisted JWT via /api/auth/me across page refreshes and register 401 handler
  useEffect(() => {
    setUnauthorizedHandler((msg) => {
      clearAuthToken();
      localStorage.removeItem('skff_auth');
      setAuth({ currentUser: null, role: null });
      setIsAdminMode(false);
      showToast(msg || 'Session expired. Please log in again.');
      navigateTo('login');
    });

    const token = getAuthToken();
    if (!token) {
      setAuthLoading(false);
      return () => setUnauthorizedHandler(null);
    }

    let cancelled = false;
    (async () => {
      try {
        const meRes = await apiGet('/auth/me');
        if (cancelled) return;
        const verifiedUser = meRes?.user;
        const normalizedRole = normalizePortalRole(verifiedUser?.role);
        if (!verifiedUser || !normalizedRole) {
          clearAuthToken();
          setAuth({ currentUser: null, role: null });
          setIsAdminMode(false);
          return;
        }
        setAuth({
          currentUser: { ...verifiedUser, role: normalizedRole },
          role: normalizedRole,
        });
        setIsAdminMode(normalizedRole === 'ADMIN');
      } catch (err) {
        if (cancelled) return;
        if (err?.status === 401 || err?.status === 403 || !err?.isNetworkError) {
          clearAuthToken();
          localStorage.removeItem('skff_auth');
          setAuth({ currentUser: null, role: null });
          setIsAdminMode(false);
          setProducts([]);
          setInventory([]);
          setInventoryError(null);
          setUsers([]);
          setUsersError(null);
          setWishlist([]);
          setWishlistProducts([]);
          setWishlistError(null);
          setOrders([]);
          setOrdersError(null);
          setQuoteRequests([]);
          setQuotationsError(null);
          setSampleRequests([]);
          setSamplesError(null);
        }
      } finally {
        if (!cancelled) {
          setAuthLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      setUnauthorizedHandler(null);
    };
  }, [navigateTo, showToast]);

  // Dual-Role Login Handler (Backend JWT + /auth/me verification)
  const loginUser = async (usernameInput, passwordInput, targetRole) => {
    if (!usernameInput || !usernameInput.trim()) {
      return { success: false, message: 'Please enter a valid username or email address.' };
    }
    if (!passwordInput || !passwordInput.trim()) {
      return { success: false, message: 'Please enter your password.' };
    }

    const normalizedTarget = normalizePortalRole(targetRole);
    if (!normalizedTarget) {
      return { success: false, message: 'Invalid role selection.' };
    }

    const loginEndpoint =
      normalizedTarget === 'ADMIN' ? '/auth/admin/login' : '/auth/sales-executive/login';

    try {
      const loginRes = await apiPost(
        loginEndpoint,
        {
          identifier: usernameInput.trim(),
          password: passwordInput,
        },
        { skipAuth: true }
      );

      if (!loginRes?.token) {
        return { success: false, message: 'Authentication succeeded without a session token.' };
      }

      setAuthToken(loginRes.token);

      const meRes = await apiGet('/auth/me');
      const verifiedUser = meRes?.user || loginRes.user;
      const verifiedRole = normalizePortalRole(verifiedUser?.role);

      if (!verifiedUser || !verifiedRole) {
        clearAuthToken();
        return { success: false, message: 'Unable to verify authenticated user role.' };
      }

      const session = {
        currentUser: { ...verifiedUser, role: verifiedRole },
        role: verifiedRole,
      };
      setAuth(session);
      setIsAdminMode(verifiedRole === 'ADMIN');

      if (verifiedRole === 'ADMIN') {
        showToast('Authenticated successfully as Admin!');
        navigateTo('admin');
      } else {
        showToast(`Welcome back, ${verifiedUser.name || 'Sales Executive'}!`);
        navigateTo('worker-dashboard');
      }

      return { success: true, user: session.currentUser };
    } catch (error) {
      clearAuthToken();
      localStorage.removeItem('skff_auth');
      setAuth({ currentUser: null, role: null });
      setIsAdminMode(false);
      return {
        success: false,
        status: error?.status || 0,
        message: error?.message || 'Unable to log in. Please check your credentials and try again.',
      };
    }
  };

  // Logout Handler (Revokes JWT in backend & clears local session)
  const logoutUser = async () => {
    const token = getAuthToken();
    try {
      if (token) {
        await apiPost('/auth/logout', {});
      }
    } catch {
      // Clear local session even if token already expired or server unreachable
    } finally {
      clearAuthToken();
      localStorage.removeItem('skff_auth');
      setAuth({ currentUser: null, role: null });
      setIsAdminMode(false);
      setProducts([]);
      setProductsError(null);
      setInventory([]);
      setInventoryError(null);
      setUsers([]);
      setUsersError(null);
      setWishlist([]);
      setWishlistProducts([]);
      setWishlistError(null);
      setOrders([]);
      setOrdersError(null);
      setQuoteRequests([]);
      setQuotationsError(null);
      setSampleRequests([]);
      setSamplesError(null);
      setLatestTransaction(null);
      showToast('Logged out of portal session.');
      navigateTo('home');
    }
  };

  // Catalog Fetching (Protected Express /api/products endpoints — never silently falls back to mock data)
  const fetchProducts = useCallback(async ({
    page = 1,
    limit = 20,
    search = '',
    category = 'ALL',
    availabilityStatus = '',
    isActive,
  } = {}) => {
    const token = getAuthToken();
    if (!token) {
      const authMessage = 'Please sign in via Portal Login (Admin or Sales Executive) to view live catalog products.';
      setProducts([]);
      setProductsPagination({
        totalRecords: 0,
        currentPage: 1,
        pageSize: limit,
        totalPages: 0,
        hasNextPage: false,
        hasPrevPage: false,
      });
      setProductsError(authMessage);
      return { success: false, status: 401, message: authMessage };
    }

    setProductsLoading(true);
    setProductsError(null);
    try {
      const res = await apiGet('/products', {
        query: {
          page,
          limit,
          search: search && String(search).trim() ? String(search).trim() : undefined,
          category: mapFrontendCategoryToBackend(category),
          availabilityStatus: availabilityStatus || undefined,
          isActive,
        },
      });
      const mapped = Array.isArray(res?.products)
        ? res.products.map(mapBackendProduct).filter(Boolean)
        : [];
      setProducts(mapped);
      if (res?.pagination) {
        setProductsPagination(res.pagination);
      }
      return { success: true, products: mapped, pagination: res?.pagination || null };
    } catch (error) {
      const message = error?.message || 'Failed to load products from the backend.';
      setProducts([]);
      setProductsError(message);
      return { success: false, status: error?.status || 0, message };
    } finally {
      setProductsLoading(false);
    }
  }, []);

  const fetchProductById = useCallback(async (productId) => {
    if (!productId) {
      return { success: false, status: 400, message: 'No product selected.' };
    }
    const token = getAuthToken();
    if (!token) {
      return {
        success: false,
        status: 401,
        message: 'Please sign in via Portal Login (Admin or Sales Executive) to view product details.',
      };
    }

    try {
      const res = await apiGet(`/products/${encodeURIComponent(productId)}`);
      const mapped = mapBackendProduct(res?.product);
      if (!mapped) {
        return { success: false, status: 404, message: 'Product not found.' };
      }
      return { success: true, product: mapped };
    } catch (error) {
      return {
        success: false,
        status: error?.status || 0,
        message: error?.message || 'Failed to load product details.',
      };
    }
  }, []);

  const fetchWishlist = useCallback(async () => {
    const token = getAuthToken();
    if (!token) {
      const authMessage = 'Please sign in via Portal Login (Admin or Sales Executive) to view your saved wishlist.';
      setWishlist([]);
      setWishlistProducts([]);
      setWishlistError(authMessage);
      return { success: false, status: 401, message: authMessage };
    }

    setWishlistLoading(true);
    setWishlistError(null);
    try {
      const res = await apiGet('/wishlist');
      const extracted = extractWishlistState(res, products);
      setWishlist(extracted.ids);
      setWishlistProducts(extracted.products);
      return { success: true, wishlist: extracted.ids, products: extracted.products };
    } catch (error) {
      const message = error?.message || 'Failed to load wishlist from backend.';
      setWishlist([]);
      setWishlistProducts([]);
      setWishlistError(message);
      return { success: false, status: error?.status || 0, message };
    } finally {
      setWishlistLoading(false);
    }
  }, [products]);

  // Order Fetching & Tracking (Protected Express /api/orders endpoints)
  const fetchOrders = useCallback(async ({
    page = 1,
    limit = 20,
    status = 'ALL',
    search = '',
  } = {}) => {
    const token = getAuthToken();
    if (!token) {
      const authMessage = 'Please sign in via Portal Login (Admin or Sales Executive) to view orders.';
      setOrders([]);
      setOrdersPagination({
        totalRecords: 0,
        currentPage: 1,
        pageSize: limit,
        totalPages: 0,
        hasNextPage: false,
        hasPrevPage: false,
      });
      setOrdersError(authMessage);
      return { success: false, status: 401, message: authMessage };
    }

    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const res = await apiGet('/orders', {
        query: {
          page,
          limit,
          status: status && String(status).trim().toUpperCase() !== 'ALL' ? status : undefined,
          search: search && String(search).trim() ? String(search).trim() : undefined,
        },
      });
      const mapped = Array.isArray(res?.orders)
        ? res.orders.map(mapBackendOrder).filter(Boolean)
        : [];
      setOrders(mapped);
      if (res?.pagination) {
        setOrdersPagination(res.pagination);
      }
      return { success: true, orders: mapped, pagination: res?.pagination || null };
    } catch (error) {
      const message = error?.message || 'Failed to load orders from the backend.';
      setOrders([]);
      setOrdersError(message);
      return { success: false, status: error?.status || 0, message };
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  const fetchOrderById = useCallback(async (orderId) => {
    const targetId = String(orderId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid order ID format.' };
    }
    if (!getAuthToken()) {
      return {
        success: false,
        status: 401,
        message: 'Please sign in via Portal Login (Admin or Sales Executive) to view order details.',
      };
    }

    try {
      const res = await apiGet(`/orders/${encodeURIComponent(targetId)}`);
      const mapped = mapBackendOrder(res?.order);
      if (!mapped) {
        return { success: false, status: 404, message: 'Order not found.' };
      }
      setOrders((prev) => prev.map((o) => (o.id === mapped.id ? mapped : o)));
      return { success: true, order: mapped };
    } catch (error) {
      return {
        success: false,
        status: error?.status || 0,
        message: error?.message || 'Failed to load order details.',
      };
    }
  }, []);

  const fetchOrderTracking = useCallback(async (orderId) => {
    const targetId = String(orderId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid order ID format.' };
    }
    if (!getAuthToken()) {
      return {
        success: false,
        status: 401,
        message: 'Please sign in via Portal Login (Admin or Sales Executive) to view order tracking.',
      };
    }

    try {
      const res = await apiGet(`/orders/${encodeURIComponent(targetId)}/tracking`);
      const mappedTracking = mapBackendTracking(res);
      return { success: true, tracking: mappedTracking };
    } catch (error) {
      return {
        success: false,
        status: error?.status || 0,
        message: error?.message || 'Failed to load order tracking details.',
      };
    }
  }, []);

  // Quotation Fetching (GET /api/quotations & GET /api/quotations/:id)
  const fetchQuotations = useCallback(async ({
    page = 1,
    limit = 20,
    status = 'ALL',
    search = '',
  } = {}) => {
    const token = getAuthToken();
    if (!token) {
      const authMessage = 'Please sign in via Portal Login (Admin or Sales Executive) to view quotations.';
      setQuoteRequests([]);
      setQuotationsPagination({
        totalRecords: 0,
        currentPage: 1,
        pageSize: limit,
        totalPages: 0,
        hasNextPage: false,
        hasPrevPage: false,
      });
      setQuotationsError(authMessage);
      return { success: false, status: 401, message: authMessage };
    }

    setQuotationsLoading(true);
    setQuotationsError(null);
    try {
      const res = await apiGet('/quotations', {
        query: {
          page,
          limit,
          status: status && String(status).trim().toUpperCase() !== 'ALL' ? status : undefined,
          search: search && String(search).trim() ? String(search).trim() : undefined,
        },
      });
      const mapped = Array.isArray(res?.quotations)
        ? res.quotations.map(mapBackendQuotation).filter(Boolean)
        : [];
      setQuoteRequests(mapped);
      if (res?.pagination) {
        setQuotationsPagination(res.pagination);
      }
      return { success: true, quotations: mapped, pagination: res?.pagination || null };
    } catch (error) {
      const message = error?.message || 'Failed to load quotations from backend.';
      setQuoteRequests([]);
      setQuotationsError(message);
      return { success: false, status: error?.status || 0, message };
    } finally {
      setQuotationsLoading(false);
    }
  }, []);

  const fetchQuotationById = useCallback(async (quotationId) => {
    const targetId = String(quotationId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid quotation ID format.' };
    }
    if (!getAuthToken()) {
      return {
        success: false,
        status: 401,
        message: 'Please sign in via Portal Login (Admin or Sales Executive) to view quotation details.',
      };
    }

    try {
      const res = await apiGet(`/quotations/${encodeURIComponent(targetId)}`);
      const mapped = mapBackendQuotation(res?.quotation);
      if (!mapped) {
        return { success: false, status: 404, message: 'Quotation not found.' };
      }
      setQuoteRequests((prev) => prev.map((q) => (q.id === mapped.id ? mapped : q)));
      return { success: true, quotation: mapped };
    } catch (error) {
      return {
        success: false,
        status: error?.status || 0,
        message: error?.message || 'Failed to load quotation details.',
      };
    }
  }, []);

  // Sample Request Fetching (GET /api/sample-requests & GET /api/sample-requests/:id)
  const fetchSampleRequests = useCallback(async ({
    page = 1,
    limit = 20,
    status = 'ALL',
    search = '',
  } = {}) => {
    const token = getAuthToken();
    if (!token) {
      const authMessage = 'Please sign in via Portal Login (Admin or Sales Executive) to view sample requests.';
      setSampleRequests([]);
      setSamplePagination({
        totalRecords: 0,
        currentPage: 1,
        pageSize: limit,
        totalPages: 0,
        hasNextPage: false,
        hasPrevPage: false,
      });
      setSamplesError(authMessage);
      return { success: false, status: 401, message: authMessage };
    }

    setSamplesLoading(true);
    setSamplesError(null);
    try {
      const res = await apiGet('/sample-requests', {
        query: {
          page,
          limit,
          status: status && String(status).trim().toUpperCase() !== 'ALL' ? status : undefined,
          search: search && String(search).trim() ? String(search).trim() : undefined,
        },
      });
      const mapped = Array.isArray(res?.sampleRequests)
        ? res.sampleRequests.map(mapBackendSampleRequest).filter(Boolean)
        : [];
      setSampleRequests(mapped);
      if (res?.pagination) {
        setSamplePagination(res.pagination);
      }
      return { success: true, sampleRequests: mapped, pagination: res?.pagination || null };
    } catch (error) {
      const message = error?.message || 'Failed to load sample requests from backend.';
      setSampleRequests([]);
      setSamplesError(message);
      return { success: false, status: error?.status || 0, message };
    } finally {
      setSamplesLoading(false);
    }
  }, []);

  const fetchSampleRequestById = useCallback(async (sampleId) => {
    const targetId = String(sampleId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid sample request ID format.' };
    }
    if (!getAuthToken()) {
      return {
        success: false,
        status: 401,
        message: 'Please sign in via Portal Login (Admin or Sales Executive) to view sample request details.',
      };
    }

    try {
      const res = await apiGet(`/sample-requests/${encodeURIComponent(targetId)}`);
      const mapped = mapBackendSampleRequest(res?.sampleRequest);
      if (!mapped) {
        return { success: false, status: 404, message: 'Sample request not found.' };
      }
      setSampleRequests((prev) => prev.map((s) => (s.id === mapped.id ? mapped : s)));
      return { success: true, sampleRequest: mapped };
    } catch (error) {
      return {
        success: false,
        status: error?.status || 0,
        message: error?.message || 'Failed to load sample request details.',
      };
    }
  }, []);

  // Inventory Management (GET /api/inventory & PATCH /api/inventory/:productId)
  const fetchInventory = useCallback(async ({
    page = 1,
    limit = 20,
    search = '',
    category = 'ALL',
    availabilityStatus = '',
  } = {}) => {
    const token = getAuthToken();
    if (!token) {
      const authMessage = 'Please sign in via Portal Login (Admin or Sales Executive) to view inventory.';
      setInventory([]);
      setInventoryPagination({
        totalRecords: 0,
        currentPage: 1,
        pageSize: limit,
        totalPages: 0,
        hasNextPage: false,
        hasPrevPage: false,
      });
      setInventoryError(authMessage);
      return { success: false, status: 401, message: authMessage };
    }

    setInventoryLoading(true);
    setInventoryError(null);
    try {
      const res = await apiGet('/inventory', {
        query: {
          page,
          limit,
          search: search && String(search).trim() ? String(search).trim() : undefined,
          category: mapFrontendCategoryToBackend(category),
          availabilityStatus: availabilityStatus || undefined,
        },
      });
      const items = Array.isArray(res?.inventory)
        ? res.inventory.map((item) => ({
            ...item,
            id: String(item.id || item._id || ''),
            availability: mapAvailabilityLabel(item.availabilityStatus),
          }))
        : [];
      setInventory(items);
      if (res?.pagination) {
        setInventoryPagination(res.pagination);
      }
      return { success: true, inventory: items, pagination: res?.pagination || null };
    } catch (error) {
      const message = error?.message || 'Failed to load inventory from backend.';
      setInventory([]);
      setInventoryError(message);
      return { success: false, status: error?.status || 0, message };
    } finally {
      setInventoryLoading(false);
    }
  }, []);

  const updateInventoryItem = async (productId, { availabilityStatus, stockQuantity } = {}) => {
    if (normalizePortalRole(auth?.role) !== 'ADMIN') {
      const message = 'Only Admins can update product inventory.';
      showToast(message);
      return { success: false, status: 403, message };
    }
    const targetId = String(productId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid product ID format.' };
    }

    const body = {};
    if (availabilityStatus !== undefined) body.availabilityStatus = availabilityStatus;
    if (stockQuantity !== undefined) body.stockQuantity = stockQuantity;

    try {
      const res = await apiPatch(`/inventory/${encodeURIComponent(targetId)}`, body);
      const updatedInv = res?.inventory;
      if (updatedInv) {
        const nextStatus = updatedInv.availabilityStatus;
        const nextQty = updatedInv.stockQuantity;
        setInventory((prev) =>
          prev.map((item) =>
            String(item.id) === targetId
              ? {
                  ...item,
                  availabilityStatus: nextStatus,
                  stockQuantity: nextQty,
                  availability: mapAvailabilityLabel(nextStatus),
                }
              : item
          )
        );
        setProducts((prev) =>
          prev.map((p) =>
            String(p.id || p._id) === targetId
              ? {
                  ...p,
                  availabilityStatus: nextStatus,
                  stockQuantity: nextQty,
                  availability: mapAvailabilityLabel(nextStatus),
                }
              : p
          )
        );
      }
      showToast(res?.message || 'Inventory updated successfully.');
      return { success: true, inventory: updatedInv };
    } catch (error) {
      const message = error?.message || 'Failed to update inventory.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Admin-only Portal User Management (GET /api/auth/users & POST /api/auth/register)
  const fetchUsers = useCallback(async ({ page = 1, limit = 20 } = {}) => {
    const token = getAuthToken();
    if (!token) {
      const authMessage = 'Please sign in as Admin to view portal users.';
      setUsers([]);
      setUsersError(authMessage);
      return { success: false, status: 401, message: authMessage };
    }

    setUsersLoading(true);
    setUsersError(null);
    try {
      const res = await apiGet('/auth/users', { query: { page, limit } });
      const fetchedUsers = Array.isArray(res?.users) ? res.users : [];
      setUsers(fetchedUsers);
      if (res?.pagination) {
        setUsersPagination(res.pagination);
      }
      return { success: true, users: fetchedUsers, pagination: res?.pagination || null };
    } catch (error) {
      const message = error?.message || 'Failed to load portal users.';
      setUsers([]);
      setUsersError(message);
      return { success: false, status: error?.status || 0, message };
    } finally {
      setUsersLoading(false);
    }
  }, []);

  const registerSalesExecutive = async ({
    name,
    email,
    username,
    password,
    title,
    phone,
    department,
  }) => {
    if (normalizePortalRole(auth?.role) !== 'ADMIN') {
      const message = 'Only Admins can register Sales Executive accounts.';
      showToast(message);
      return { success: false, status: 403, message };
    }

    try {
      const payload = {
        name: String(name || '').trim(),
        email: String(email || '').trim(),
        password,
        ...(username && String(username).trim() ? { username: String(username).trim() } : {}),
        ...(title && String(title).trim() ? { title: String(title).trim() } : {}),
        ...(phone && String(phone).trim() ? { phone: String(phone).trim() } : {}),
        ...(department && String(department).trim() ? { department: String(department).trim() } : {}),
      };
      const res = await apiPost('/auth/register', payload);
      if (res?.user) {
        setUsers((prev) => [res.user, ...prev]);
      }
      showToast(res?.message || 'Sales Executive account created.');
      return { success: true, user: res?.user };
    } catch (error) {
      const message = error?.message || 'Failed to register Sales Executive account.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Load initial catalog, inventory, wishlist, orders, quotations, samples & Admin users automatically when authenticated
  useEffect(() => {
    const normalized = normalizePortalRole(auth?.role);
    if (normalized && getAuthToken()) {
      void fetchProducts({ page: 1, limit: 20 });
      void fetchInventory({ page: 1, limit: 20 });
      void fetchWishlist();
      void fetchOrders({ page: 1, limit: 20 });
      void fetchQuotations({ page: 1, limit: 20 });
      void fetchSampleRequests({ page: 1, limit: 20 });
      if (normalized === 'ADMIN') {
        void fetchUsers({ page: 1, limit: 20 });
      } else {
        setUsers([]);
        setUsersError(null);
      }
    } else if (!getAuthToken()) {
      setProducts([]);
      setProductsError('Please sign in via Portal Login (Admin or Sales Executive) to view live catalog products.');
      setInventory([]);
      setInventoryError('Please sign in via Portal Login (Admin or Sales Executive) to view inventory.');
      setUsers([]);
      setUsersError(null);
      setWishlist([]);
      setWishlistProducts([]);
      setWishlistError('Please sign in via Portal Login (Admin or Sales Executive) to view your saved wishlist.');
      setOrders([]);
      setOrdersError('Please sign in via Portal Login (Admin or Sales Executive) to view orders.');
      setQuoteRequests([]);
      setQuotationsError('Please sign in via Portal Login (Admin or Sales Executive) to view quotations.');
      setSampleRequests([]);
      setSamplesError('Please sign in via Portal Login (Admin or Sales Executive) to view sample requests.');
    }
  }, [
    auth?.role,
    fetchProducts,
    fetchInventory,
    fetchWishlist,
    fetchOrders,
    fetchQuotations,
    fetchSampleRequests,
    fetchUsers,
  ]);

  // Cart Operations (Uses MongoDB product IDs only; blocks OUT_OF_STOCK)
  const addToCart = (product, quantity = 1, packSize = null) => {
    const productId = String(product?.id || product?._id || '');
    if (!isMongoObjectId(productId)) {
      showToast('This product cannot be added to cart without a valid catalog ID.');
      return;
    }
    if (product?.availabilityStatus === 'OUT_OF_STOCK') {
      showToast(`"${product.name}" is currently out of stock.`);
      return;
    }
    const safeQuantity = Number.isInteger(Number(quantity)) && Number(quantity) >= 1 ? Number(quantity) : 1;
    const targetPackSize = packSize || (product.packSizes?.length ? product.packSizes[0] : 'Standard');
    setCart((prevCart) => {
      const existingIndex = prevCart.findIndex(
        (item) => item.id === productId && item.packSize === targetPackSize
      );
      if (existingIndex > -1) {
        const updated = [...prevCart];
        updated[existingIndex] = {
          ...updated[existingIndex],
          quantity: updated[existingIndex].quantity + safeQuantity,
        };
        return updated;
      }
      return [
        ...prevCart,
        {
          id: productId,
          _id: productId,
          sku: product.sku,
          name: product.name || product.productName,
          category: product.category,
          image: product.image || '',
          price: typeof product.price === 'number' ? product.price : 0,
          availabilityStatus: product.availabilityStatus || 'AVAILABLE_ON_REQUEST',
          quoteRequired: false,
          packSize: targetPackSize,
          quantity: safeQuantity,
        },
      ];
    });
    showToast(`Added "${product.name || product.productName}" (${targetPackSize}) to Cart!`);
  };

  const removeFromCart = (id, packSize) => {
    setCart((prev) => prev.filter((item) => !(item.id === id && item.packSize === packSize)));
    showToast('Item removed from cart.');
  };

  const updateCartQuantity = (id, packSize, delta) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.id === id && item.packSize === packSize) {
            const newQty = item.quantity + delta;
            return newQty > 0 ? { ...item, quantity: newQty } : null;
          }
          return item;
        })
        .filter(Boolean)
    );
  };

  const clearCart = () => setCart([]);

  const isCartContainsQuoteRequired = cart.some((item) => item.quoteRequired || item.price === null);

  const cartSubtotal = cart.reduce((acc, item) => {
    if (item.price && !item.quoteRequired) {
      return acc + item.price * item.quantity;
    }
    return acc;
  }, 0);

  // Wishlist Operations (Backed by Express /api/wishlist)
  const toggleWishlist = async (productId) => {
    const targetId = String(productId || '');
    if (!getAuthToken()) {
      const message = 'Please sign in via Portal Login (Admin or Sales Executive) to manage your wishlist.';
      showToast(message);
      return { success: false, status: 401, message };
    }
    if (!isMongoObjectId(targetId)) {
      const message = 'Invalid product ID for wishlist.';
      showToast(message);
      return { success: false, status: 400, message };
    }

    const exists = wishlist.includes(targetId);
    try {
      const res = exists
        ? await apiDelete(`/wishlist/${encodeURIComponent(targetId)}`)
        : await apiPost('/wishlist', { productId: targetId });
      const extracted = extractWishlistState(res, products);
      setWishlist(extracted.ids);
      setWishlistProducts(extracted.products);
      setWishlistError(null);
      showToast(exists ? 'Removed from Wishlist' : 'Added to Wishlist!');
      return { success: true, wishlist: extracted.ids, products: extracted.products };
    } catch (error) {
      const message = error?.message || 'Failed to update wishlist.';
      showToast(message);
      if (error?.status === 409 || error?.status === 404) {
        void fetchWishlist();
      }
      return { success: false, status: error?.status || 0, message };
    }
  };

  const isWishlisted = (productId) => wishlist.includes(String(productId || ''));

  // RFQ / Sample Modal Trigger
  const openRFQModal = (product = null, mode = 'QUOTE') => {
    const normalizedMode = mode === 'SAMPLE' ? 'SAMPLE' : 'QUOTE';
    setRfqModal({ isOpen: true, presetProduct: product, mode: normalizedMode });
  };

  const closeRFQModal = () => {
    setRfqModal({ isOpen: false, presetProduct: null, mode: 'QUOTE' });
  };

  // Submit Quotation Request (POST /api/quotations)
  const submitQuoteRequest = async (quoteData, { skipNavigate = false } = {}) => {
    if (!getAuthToken() || !normalizePortalRole(auth?.role)) {
      const message = 'Please sign in via Portal Login (Admin or Sales Executive) to submit a quotation request.';
      showToast(message);
      return { success: false, status: 401, message };
    }

    const sourceItems = Array.isArray(quoteData?.items) ? quoteData.items : [];
    if (!sourceItems.length) {
      const message = 'Select at least one active catalog product for your quotation request.';
      showToast(message);
      return { success: false, status: 400, message };
    }

    const invalidItem = sourceItems.find(
      (item) => !isMongoObjectId(String(item?.productId || item?.id || item?._id || ''))
    );
    if (invalidItem) {
      const message = 'Invalid product ID in quotation request. Select products from the live SKFF catalog.';
      showToast(message);
      return { success: false, status: 400, message };
    }

    const payload = toBackendCreateQuotationPayload({
      customerName: quoteData?.customerName,
      customerEmail: quoteData?.customerEmail ?? quoteData?.email,
      customerPhone: quoteData?.customerPhone ?? quoteData?.phone,
      companyName: quoteData?.companyName,
      deliveryAddress: quoteData?.deliveryAddress ?? quoteData?.shippingAddress,
      items: sourceItems,
      notes: quoteData?.notes ?? quoteData?.message,
    });

    try {
      const res = await apiPost('/quotations', payload);
      const created = mapBackendQuotation(res?.quotation);
      if (created) {
        setQuoteRequests((prev) => [created, ...prev]);
        setLatestTransaction({ type: 'QUOTE', data: created });
      }
      showToast(`Quotation ${created?.quotationNumber || ''} submitted successfully!`.trim());
      if (!skipNavigate) {
        navigateTo('order-confirmation');
      }
      return { success: true, quotation: created };
    } catch (error) {
      const message = error?.message || 'Failed to submit quotation request.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Submit Sample Request (POST /api/sample-requests)
  const submitSampleRequest = async (sampleData, { skipNavigate = false } = {}) => {
    if (!getAuthToken() || !normalizePortalRole(auth?.role)) {
      const message = 'Please sign in via Portal Login (Admin or Sales Executive) to submit a sample request.';
      showToast(message);
      return { success: false, status: 401, message };
    }

    const sourceItems = Array.isArray(sampleData?.items) ? sampleData.items : [];
    if (!sourceItems.length) {
      const message = 'Select at least one active catalog product for your sample request.';
      showToast(message);
      return { success: false, status: 400, message };
    }

    const invalidItem = sourceItems.find(
      (item) => !isMongoObjectId(String(item?.productId || item?.id || item?._id || ''))
    );
    if (invalidItem) {
      const message = 'Invalid product ID in sample request. Select products from the live SKFF catalog.';
      showToast(message);
      return { success: false, status: 400, message };
    }

    const missingPack = sourceItems.find((item) => !item?.packSize || !String(item.packSize).trim());
    if (missingPack) {
      const message = 'Pack size is required for every sample request item.';
      showToast(message);
      return { success: false, status: 400, message };
    }

    const payload = toBackendCreateSamplePayload({
      customerName: sampleData?.customerName,
      customerEmail: sampleData?.customerEmail ?? sampleData?.email,
      customerPhone: sampleData?.customerPhone ?? sampleData?.phone,
      companyName: sampleData?.companyName,
      deliveryAddress: sampleData?.deliveryAddress ?? sampleData?.shippingAddress,
      items: sourceItems,
      requestNotes: sampleData?.requestNotes ?? sampleData?.notes ?? sampleData?.message,
    });

    try {
      const res = await apiPost('/sample-requests', payload);
      const created = mapBackendSampleRequest(res?.sampleRequest);
      if (created) {
        setSampleRequests((prev) => [created, ...prev]);
        setLatestTransaction({ type: 'SAMPLE', data: created });
      }
      showToast(`Sample request ${created?.sampleRequestNumber || ''} submitted successfully!`.trim());
      if (!skipNavigate) {
        navigateTo('order-confirmation');
      }
      return { success: true, sampleRequest: created };
    } catch (error) {
      const message = error?.message || 'Failed to submit sample request.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Checkout Order Creation (POST /api/orders; clears cart ONLY on success)
  const submitOrder = async (orderData) => {
    if (!getAuthToken() || !normalizePortalRole(auth?.role)) {
      const message = 'Please sign in via Portal Login (Admin or Sales Executive) to place an order.';
      showToast(message);
      return { success: false, status: 401, message };
    }

    const sourceItems = Array.isArray(orderData?.items) ? orderData.items : cart;
    if (!sourceItems.length) {
      const message = 'Your cart is empty. Add catalog products before placing an order.';
      showToast(message);
      return { success: false, status: 400, message };
    }

    const invalidItem = sourceItems.find(
      (item) => !isMongoObjectId(String(item?.productId || item?.id || item?._id || ''))
    );
    if (invalidItem) {
      const message = 'Cart contains an invalid product reference. Please remove it and re-add from the catalog.';
      showToast(message);
      return { success: false, status: 400, message };
    }

    const payload = toBackendCreateOrderPayload({
      customerName: orderData?.customerName,
      customerEmail: orderData?.customerEmail ?? orderData?.email,
      customerPhone: orderData?.customerPhone ?? orderData?.phone,
      deliveryAddress: orderData?.deliveryAddress ?? orderData?.shippingAddress,
      items: sourceItems,
      notes: orderData?.notes,
    });

    try {
      const res = await apiPost('/orders', payload);
      const created = mapBackendOrder(res?.order);
      if (created) {
        setOrders((prev) => [created, ...prev]);
        setLatestTransaction({ type: 'ORDER', data: created });
      }
      clearCart();
      showToast(`Order ${created?.orderNumber || ''} placed successfully!`.trim());
      navigateTo('order-confirmation');
      return { success: true, order: created };
    } catch (error) {
      const message = error?.message || 'Failed to place order. Your cart items have been preserved.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Sales Executive / Admin Create Order (POST /api/orders)
  const createWorkerOrder = async (orderPayload) => {
    if (!getAuthToken() || !normalizePortalRole(auth?.role)) {
      const message = 'Please sign in via Portal Login (Admin or Sales Executive) to create an order.';
      showToast(message);
      return { success: false, status: 401, message };
    }

    const sourceItems = Array.isArray(orderPayload?.items) ? orderPayload.items : [];
    if (!sourceItems.length) {
      const message = 'Please select at least one product for the order.';
      showToast(message);
      return { success: false, status: 400, message };
    }

    const invalidItem = sourceItems.find(
      (item) => !isMongoObjectId(String(item?.productId || item?.id || item?._id || ''))
    );
    if (invalidItem) {
      const message = 'Order contains an invalid product ID. Select products from the live SKFF catalog.';
      showToast(message);
      return { success: false, status: 400, message };
    }

    const payload = toBackendCreateOrderPayload({
      customerName: orderPayload?.customerName,
      customerEmail: orderPayload?.customerEmail ?? orderPayload?.email,
      customerPhone: orderPayload?.customerPhone ?? orderPayload?.phone,
      deliveryAddress: orderPayload?.deliveryAddress ?? orderPayload?.shippingAddress,
      items: sourceItems,
      notes: orderPayload?.notes ?? orderPayload?.clientNotes,
    });

    try {
      const res = await apiPost('/orders', payload);
      const created = mapBackendOrder(res?.order);
      if (created) {
        setOrders((prev) => [created, ...prev]);
      }
      showToast(`Order ${created?.orderNumber || ''} created & submitted!`.trim());
      return { success: true, order: created };
    } catch (error) {
      const message = error?.message || 'Failed to create order.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Admin-only Order Details Update (PUT /api/orders/:id)
  const updateOrderDetails = async (orderId, detailPayload) => {
    if (normalizePortalRole(auth?.role) !== 'ADMIN') {
      const message = 'Only Admins can update order details.';
      showToast(message);
      return { success: false, status: 403, message };
    }
    const targetId = String(orderId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid order ID format.' };
    }

    try {
      const res = await apiPut(`/orders/${encodeURIComponent(targetId)}`, detailPayload);
      const updated = mapBackendOrder(res?.order);
      if (updated) {
        setOrders((prev) => prev.map((ord) => (ord.id === targetId ? updated : ord)));
        if (updated.status === ORDER_STATUSES.CONFIRMED || updated.status === ORDER_STATUSES.CANCELLED) {
          void fetchProducts();
          void fetchInventory();
        }
      }
      showToast(res?.message || 'Order details updated successfully.');
      return { success: true, order: updated };
    } catch (error) {
      const message = error?.message || 'Failed to update order details.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Admin-only Order Tracking Update (PATCH /api/orders/:id/tracking)
  const updateOrderTracking = async (orderId, trackingPayload) => {
    if (normalizePortalRole(auth?.role) !== 'ADMIN') {
      const message = 'Only Admins can update order tracking details.';
      showToast(message);
      return { success: false, status: 403, message };
    }
    const targetId = String(orderId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid order ID format.' };
    }

    try {
      const res = await apiPatch(`/orders/${encodeURIComponent(targetId)}/tracking`, trackingPayload);
      const updatedTracking = res?.tracking;
      if (updatedTracking) {
        setOrders((prev) =>
          prev.map((ord) =>
            ord.id === targetId
              ? { ...ord, tracking: { ...ord.tracking, ...updatedTracking } }
              : ord
          )
        );
      }
      showToast(res?.message || 'Order tracking details updated.');
      return { success: true, tracking: updatedTracking };
    } catch (error) {
      const message = error?.message || 'Failed to update order tracking.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Admin Product CRUD Actions (Express /api/products)
  const addProduct = async (newProductForm) => {
    try {
      const payload = toBackendProductPayload(newProductForm);
      const res = await apiPost('/products', payload);
      const created = mapBackendProduct(res?.product);
      if (created) {
        setProducts((prev) => [created, ...prev]);
        void fetchInventory();
      }
      showToast(`Product "${created?.name || payload.productName}" added to catalog.`);
      return { success: true, product: created };
    } catch (error) {
      const message = error?.message || 'Failed to create product.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  const updateProduct = async (id, updatedFields) => {
    try {
      const payload = toBackendProductPayload(updatedFields);
      const res = await apiPut(`/products/${encodeURIComponent(id)}`, payload);
      const updated = mapBackendProduct(res?.product);
      if (updated) {
        setProducts((prev) => prev.map((p) => (p.id === id || p._id === id ? updated : p)));
        void fetchInventory();
      }
      showToast('Product updated successfully.');
      return { success: true, product: updated };
    } catch (error) {
      const message = error?.message || 'Failed to update product.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  const deleteProduct = async (id) => {
    try {
      await apiDelete(`/products/${encodeURIComponent(id)}`);
      setProducts((prev) => prev.filter((p) => p.id !== id && p._id !== id));
      void fetchInventory();
      showToast('Product deleted from catalog.');
      return { success: true };
    } catch (error) {
      const message = error?.message || 'Failed to delete product.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Admin-only Order Status Update (PATCH /api/orders/:id/status)
  const updateOrderStatus = async (orderId, newStatus, { statusNote = '', tracking } = {}) => {
    if (normalizePortalRole(auth?.role) !== 'ADMIN') {
      const message = 'Only Admins can update order status.';
      showToast(message);
      return { success: false, status: 403, message };
    }
    const targetId = String(orderId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid order ID format.' };
    }

    try {
      const body = { status: newStatus };
      if (statusNote && String(statusNote).trim()) {
        body.statusNote = String(statusNote).trim();
      }
      if (tracking && typeof tracking === 'object') {
        body.tracking = tracking;
      }
      const res = await apiPatch(`/orders/${encodeURIComponent(targetId)}/status`, body);
      const updated = mapBackendOrder(res?.order);
      if (updated) {
        setOrders((prev) => prev.map((ord) => (ord.id === targetId ? updated : ord)));
        if (updated.status === ORDER_STATUSES.CONFIRMED || updated.status === ORDER_STATUSES.CANCELLED) {
          void fetchProducts();
          void fetchInventory();
        }
      }
      showToast(res?.message || `Order status updated to ${newStatus}.`);
      return { success: true, order: updated };
    } catch (error) {
      const message = error?.message || 'Failed to update order status.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Admin-only Quotation Pricing/Notes Update (PUT /api/quotations/:id)
  const updateQuoteDetails = async (quotationId, { items, adminNotes, status } = {}) => {
    if (normalizePortalRole(auth?.role) !== 'ADMIN') {
      const message = 'Only Admins can update quotation pricing or admin notes.';
      showToast(message);
      return { success: false, status: 403, message };
    }
    const targetId = String(quotationId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid quotation ID format.' };
    }

    try {
      const body = {};
      if (items !== undefined) body.items = items;
      if (adminNotes !== undefined) body.adminNotes = adminNotes;
      if (status !== undefined) body.status = status;

      const res = await apiPut(`/quotations/${encodeURIComponent(targetId)}`, body);
      const updated = mapBackendQuotation(res?.quotation);
      if (updated) {
        setQuoteRequests((prev) => prev.map((q) => (q.id === targetId ? updated : q)));
      }
      showToast(res?.message || 'Quotation updated successfully.');
      return { success: true, quotation: updated };
    } catch (error) {
      const message = error?.message || 'Failed to update quotation.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Quotation Status Update (PATCH /api/quotations/:id/status)
  // Admin: full workflow + pricing/adminNotes; Sales Executive: own QUOTED -> ACCEPTED or REJECTED only.
  const updateQuoteStatus = async (quotationId, newStatus, { items, adminNotes } = {}) => {
    const role = normalizePortalRole(auth?.role);
    if (!getAuthToken() || !role) {
      const message = 'Please sign in to update quotation status.';
      showToast(message);
      return { success: false, status: 401, message };
    }
    const targetId = String(quotationId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid quotation ID format.' };
    }

    let body;
    if (role === 'ADMIN') {
      body = { status: newStatus };
      if (items !== undefined) body.items = items;
      if (adminNotes !== undefined) body.adminNotes = adminNotes;
    } else {
      if (newStatus !== QUOTATION_STATUSES.ACCEPTED && newStatus !== QUOTATION_STATUSES.REJECTED) {
        const message = 'Sales Executives can only accept or reject a QUOTED quotation.';
        showToast(message);
        return { success: false, status: 403, message };
      }
      body = { status: newStatus };
    }

    try {
      const res = await apiPatch(`/quotations/${encodeURIComponent(targetId)}/status`, body);
      const updated = mapBackendQuotation(res?.quotation);
      if (updated) {
        setQuoteRequests((prev) => prev.map((q) => (q.id === targetId ? updated : q)));
      }
      showToast(res?.message || `Quotation status updated to ${newStatus}.`);
      return { success: true, quotation: updated };
    } catch (error) {
      const message = error?.message || 'Failed to update quotation status.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Admin-only Sample Request Details/Notes Update (PUT /api/sample-requests/:id)
  const updateSampleDetails = async (sampleId, detailPayload) => {
    if (normalizePortalRole(auth?.role) !== 'ADMIN') {
      const message = 'Only Admins can update sample request details.';
      showToast(message);
      return { success: false, status: 403, message };
    }
    const targetId = String(sampleId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid sample request ID format.' };
    }

    try {
      const res = await apiPut(`/sample-requests/${encodeURIComponent(targetId)}`, detailPayload);
      const updated = mapBackendSampleRequest(res?.sampleRequest);
      if (updated) {
        setSampleRequests((prev) => prev.map((s) => (s.id === targetId ? updated : s)));
      }
      showToast(res?.message || 'Sample request updated successfully.');
      return { success: true, sampleRequest: updated };
    } catch (error) {
      const message = error?.message || 'Failed to update sample request.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Admin-only Sample Request Status Transition (PATCH /api/sample-requests/:id/status)
  const updateSampleStatus = async (sampleId, newStatus, { adminNotes } = {}) => {
    if (normalizePortalRole(auth?.role) !== 'ADMIN') {
      const message = 'Only Admins can update sample request status.';
      showToast(message);
      return { success: false, status: 403, message };
    }
    const targetId = String(sampleId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid sample request ID format.' };
    }

    try {
      const body = { status: newStatus };
      if (adminNotes !== undefined) body.adminNotes = adminNotes;
      const res = await apiPatch(`/sample-requests/${encodeURIComponent(targetId)}/status`, body);
      const updated = mapBackendSampleRequest(res?.sampleRequest);
      if (updated) {
        setSampleRequests((prev) => prev.map((s) => (s.id === targetId ? updated : s)));
      }
      showToast(res?.message || `Sample request status updated to ${newStatus}.`);
      return { success: true, sampleRequest: updated };
    } catch (error) {
      const message = error?.message || 'Failed to update sample request status.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  // Cancel Eligible Sample Request (PATCH /api/sample-requests/:id/cancel — own NEW/UNDER_REVIEW or Admin)
  const cancelSampleRequest = async (sampleId) => {
    if (!getAuthToken() || !normalizePortalRole(auth?.role)) {
      const message = 'Please sign in to cancel a sample request.';
      showToast(message);
      return { success: false, status: 401, message };
    }
    const targetId = String(sampleId || '').trim();
    if (!isMongoObjectId(targetId)) {
      return { success: false, status: 400, message: 'Invalid sample request ID format.' };
    }

    try {
      const res = await apiPatch(`/sample-requests/${encodeURIComponent(targetId)}/cancel`, {});
      const updated = mapBackendSampleRequest(res?.sampleRequest);
      if (updated) {
        setSampleRequests((prev) => prev.map((s) => (s.id === targetId ? updated : s)));
      }
      showToast(res?.message || 'Sample request cancelled.');
      return { success: true, sampleRequest: updated };
    } catch (error) {
      const message = error?.message || 'Failed to cancel sample request.';
      showToast(message);
      return { success: false, status: error?.status || 0, message };
    }
  };

  return (
    <AppContext.Provider
      value={{
        currentPage,
        navigateTo,
        selectedProductId,
        setSelectedProductId,
        products,
        productsPagination,
        productsLoading,
        productsError,
        fetchProducts,
        fetchProductById,
        cart,
        addToCart,
        removeFromCart,
        updateCartQuantity,
        clearCart,
        isCartContainsQuoteRequired,
        cartSubtotal,
        wishlist,
        wishlistProducts,
        wishlistLoading,
        wishlistError,
        fetchWishlist,
        toggleWishlist,
        isWishlisted,
        orders,
        ordersPagination,
        ordersLoading,
        ordersError,
        fetchOrders,
        fetchOrderById,
        fetchOrderTracking,
        quoteRequests,
        quotationsPagination,
        quotationsLoading,
        quotationsError,
        fetchQuotations,
        fetchQuotationById,
        updateQuoteDetails,
        updateQuoteStatus,
        sampleRequests,
        samplePagination,
        samplesLoading,
        samplesError,
        fetchSampleRequests,
        fetchSampleRequestById,
        submitSampleRequest,
        updateSampleDetails,
        updateSampleStatus,
        cancelSampleRequest,
        user,
        setUser,
        users,
        usersPagination,
        usersLoading,
        usersError,
        fetchUsers,
        registerSalesExecutive,
        inventory,
        inventoryPagination,
        inventoryLoading,
        inventoryError,
        fetchInventory,
        updateInventoryItem,
        auth,
        authLoading,
        loginUser,
        logoutUser,
        createWorkerOrder,
        updateOrderDetails,
        updateOrderTracking,
        isAdminMode,
        setIsAdminMode,
        rfqModal,
        openRFQModal,
        closeRFQModal,
        submitQuoteRequest,
        submitOrder,
        latestTransaction,
        searchQuery,
        setSearchQuery,
        categoryFilter,
        setCategoryFilter,
        subCategoryFilter,
        setSubCategoryFilter,
        addProduct,
        updateProduct,
        deleteProduct,
        updateOrderStatus,
        toastMessage,
        showToast
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export const useApp = () => useContext(AppContext);
