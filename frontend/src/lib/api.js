import axios from 'axios';

// One axios instance for the whole app.
//  - The short-lived access token is kept in memory only (never localStorage).
//  - The refresh token lives in an httpOnly cookie the JavaScript cannot read.
//  - A 401 triggers one silent refresh, then the original request is retried.
const http = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  withCredentials: true,
  timeout: 30_000,
});

let accessToken = null;
let onSessionLost = () => {};
let refreshing = null;

export const setAccessToken = (token) => {
  accessToken = token;
};
export const setSessionLostHandler = (fn) => {
  onSessionLost = fn;
};

http.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

/** Exchanges the refresh cookie for a new access token (single flight). */
export function refreshSession() {
  if (!refreshing) {
    refreshing = axios
      .post(`${http.defaults.baseURL}/auth/refresh`, null, { withCredentials: true })
      .then((res) => {
        accessToken = res.data.data.accessToken;
        return res.data.data;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

http.interceptors.response.use(
  (res) => res,
  async (error) => {
    const { config, response } = error;
    const code = response?.data?.error?.code;
    const isAuthCall = config?.url?.startsWith('/auth/') && !config.url.startsWith('/auth/me') && !config.url.startsWith('/auth/profile') && !config.url.startsWith('/auth/change-password');
    const canRetry = response?.status === 401 && !config._retried && !isAuthCall && ['TOKEN_EXPIRED', 'UNAUTHORIZED', 'INVALID_TOKEN'].includes(code);
    if (canRetry) {
      config._retried = true;
      try {
        await refreshSession();
        return http(config);
      } catch {
        accessToken = null;
        onSessionLost();
      }
    }
    if (response?.status === 403 && code === 'ACCOUNT_DISABLED') {
      accessToken = null;
      onSessionLost();
    }
    return Promise.reject(error);
  },
);

/** Human-readable message for any thrown request error. */
export function errorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (axios.isCancel?.(error)) return 'Request cancelled.';
  const apiError = error?.response?.data?.error;
  if (apiError?.message) return apiError.message;
  if (error?.code === 'ECONNABORTED') return 'The server took too long to respond. Please try again.';
  if (error?.request && !error?.response) return 'Cannot reach the server. Check your connection and try again.';
  return fallback;
}

export const errorCode = (error) => error?.response?.data?.error?.code ?? null;

/** { fieldName: message } for a 400 validation response. */
export function fieldErrors(error) {
  const details = error?.response?.data?.error?.details;
  if (!Array.isArray(details)) return {};
  const out = {};
  for (const d of details) if (d.field && !out[d.field]) out[d.field] = d.message;
  return out;
}

/** Removes empty values so they are not sent as "?status=&search=". */
const clean = (params = {}) =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined));

// Every helper resolves to the API envelope: { data, meta? }.
export const api = {
  get: (url, params, config) => http.get(url, { params: clean(params), ...config }).then((r) => r.data),
  post: (url, body, config) => http.post(url, body, config).then((r) => r.data),
  put: (url, body) => http.put(url, body).then((r) => r.data),
  patch: (url, body) => http.patch(url, body).then((r) => r.data),
  delete: (url) => http.delete(url).then((r) => r.data),

  /** Uploads one image; resolves to { id, url }. */
  upload: (file) => {
    const form = new FormData();
    form.append('file', file);
    return http.post('/media', form).then((r) => r.data.data);
  },

  /** Downloads a file (e.g. CSV export) using the authenticated session. */
  download: async (url, params, fallbackName = 'export.csv') => {
    const res = await http.get(url, { params: clean(params), responseType: 'blob' });
    const match = /filename="([^"]+)"/.exec(res.headers['content-disposition'] || '');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(res.data);
    link.download = match?.[1] || fallbackName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  },
};

export default api;
