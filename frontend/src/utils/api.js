const DEFAULT_API_URL = 'http://localhost:5000/api';
export const AUTH_TOKEN_STORAGE_KEY = 'skff_auth_token';

const STATUS_FALLBACK_MESSAGES = {
  400: 'Invalid request data. Please review your input and try again.',
  401: 'Authentication required or session expired. Please log in again.',
  403: 'Access denied. You do not have permission to perform this action.',
  404: 'The requested resource could not be found.',
  429: 'Too many requests. Please wait a moment and try again.',
  500: 'Server error. Please try again later.',
};

let unauthorizedHandler = null;

/**
 * Registers a callback invoked when an authenticated API call returns HTTP 401.
 */
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = typeof handler === 'function' ? handler : null;
}

/**
 * Returns the normalized backend API base URL from VITE_API_URL.
 */
export function getApiBaseUrl() {
  const viteUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL
      ? String(import.meta.env.VITE_API_URL).trim()
      : '';
  const processUrl =
    typeof process !== 'undefined' && process.env?.VITE_API_URL
      ? String(process.env.VITE_API_URL).trim()
      : '';
  const base = viteUrl || processUrl || DEFAULT_API_URL;
  return base.replace(/\/+$/, '');
}

/**
 * Reads the persisted JWT token from browser storage without hardcoding credentials.
 */
export function getAuthToken() {
  try {
    return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

/**
 * Persists or clears the active JWT token in browser storage.
 */
export function setAuthToken(token) {
  try {
    if (token && typeof token === 'string') {
      localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function clearAuthToken() {
  setAuthToken(null);
}

/**
 * Structured error thrown by apiRequest for HTTP 4xx/5xx and network failures.
 */
export class ApiError extends Error {
  constructor(message, { status = 0, data = null, isNetworkError = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.isNetworkError = isNetworkError;
  }
}

/**
 * Builds a complete request URL from base URL, endpoint path, and optional query params.
 */
export function buildApiUrl(endpoint, query = null) {
  const baseUrl = getApiBaseUrl();
  let normalizedPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

  if (baseUrl.endsWith('/api') && (normalizedPath === '/api' || normalizedPath.startsWith('/api/'))) {
    normalizedPath = normalizedPath.slice(4) || '/';
  }

  let fullUrl = `${baseUrl}${normalizedPath}`;

  if (query && typeof query === 'object') {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        params.append(key, String(value));
      }
    }
    const qs = params.toString();
    if (qs) {
      fullUrl += `${fullUrl.includes('?') ? '&' : '?'}${qs}`;
    }
  }

  return fullUrl;
}

function getDefaultErrorMessage(status) {
  if (STATUS_FALLBACK_MESSAGES[status]) {
    return STATUS_FALLBACK_MESSAGES[status];
  }
  if (status >= 500) {
    return STATUS_FALLBACK_MESSAGES[500];
  }
  return 'Request failed. Please try again.';
}

async function parseResponseBody(response) {
  if (response.status === 204) {
    return null;
  }
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json().catch(() => null);
  }
  const text = await response.text().catch(() => '');
  return text ? { message: text } : null;
}

/**
 * Executes an HTTP request against the SKFF Express backend with JSON serialization,
 * optional Bearer JWT injection, and normalized error handling (400/401/403/404/500).
 */
export async function apiRequest(
  endpoint,
  { method = 'GET', body, query = null, headers = {}, token, skipAuth = false, signal } = {}
) {
  const url = buildApiUrl(endpoint, query);
  const requestHeaders = {
    Accept: 'application/json',
    ...headers,
  };

  let requestBody = body;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && body !== null && !isFormData) {
    if (!requestHeaders['Content-Type']) {
      requestHeaders['Content-Type'] = 'application/json';
    }
    if (typeof body !== 'string') {
      requestBody = JSON.stringify(body);
    }
  }

  if (!skipAuth) {
    const activeToken = token !== undefined ? token : getAuthToken();
    if (activeToken && !requestHeaders.Authorization) {
      requestHeaders.Authorization = `Bearer ${activeToken}`;
    }
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers: requestHeaders,
      body: requestBody,
      signal,
    });
  } catch (networkErr) {
    throw new ApiError('Unable to reach the SKFF backend server. Please check your connection.', {
      status: 0,
      data: { cause: networkErr?.message || 'Network error' },
      isNetworkError: true,
    });
  }

  const data = await parseResponseBody(response);

  if (!response.ok) {
    const message =
      (data && typeof data === 'object' && typeof data.message === 'string' && data.message.trim()) ||
      getDefaultErrorMessage(response.status);

    if (response.status === 401 && !skipAuth && unauthorizedHandler) {
      unauthorizedHandler(message);
    }

    throw new ApiError(message, {
      status: response.status,
      data,
    });
  }

  return data;
}

export function apiGet(endpoint, options = {}) {
  return apiRequest(endpoint, { ...options, method: 'GET' });
}

export function apiPost(endpoint, body, options = {}) {
  return apiRequest(endpoint, { ...options, method: 'POST', body });
}

export function apiPut(endpoint, body, options = {}) {
  return apiRequest(endpoint, { ...options, method: 'PUT', body });
}

export function apiPatch(endpoint, body, options = {}) {
  return apiRequest(endpoint, { ...options, method: 'PATCH', body });
}

export function apiDelete(endpoint, options = {}) {
  return apiRequest(endpoint, { ...options, method: 'DELETE' });
}

/**
 * Probes GET /api/health to verify backend and database availability.
 */
export function checkBackendHealth(options = {}) {
  return apiGet('/health', { ...options, skipAuth: true });
}
