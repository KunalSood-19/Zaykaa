/**
 * @file api.js
 * @description Centralized HTTP API client with automatic token attachment and error envelope parsing.
 */
import { getToken, getUser, setSession, clearSession } from './session.js';
import { showToast } from './toast.js';

function paiseToRupees(paise) {
  const num = Number(paise);
  if (!Number.isFinite(num)) return 0;
  return Number((num / 100).toFixed(2));
}

// Human-readable fallbacks for the statuses a proxy or a sleeping host sends.
// Never surface the raw body: Render (and most proxies) return a full HTML
// error page, which used to be dumped into the menu/checkout error banner.
const HTTP_STATUS_MESSAGES = {
  408: 'The request timed out. Please try again.',
  429: 'Too many requests. Please wait a moment and try again.',
  500: 'Our server hit an unexpected problem. Please try again.',
  502: 'Our server is restarting or temporarily unavailable. Please try again in a few seconds.',
  503: 'Our server is waking up or temporarily unavailable. Please try again in a few seconds.',
  504: 'Our server took too long to respond. Please try again.',
};

function looksLikeHtml(value) {
  return /^\s*<(!doctype|html|head|body|style|script)/i.test(String(value || ''));
}

function extractErrorMessage(json, status) {
  const candidate = json?.error?.message || json?.message;
  if (typeof candidate === 'string' && candidate.trim() && !looksLikeHtml(candidate)) {
    return candidate.trim().slice(0, 300);
  }
  return HTTP_STATUS_MESSAGES[status] || `Request failed (HTTP ${status}). Please try again.`;
}

function adaptRestaurantForCustomer(restaurant) {
  if (!restaurant || typeof restaurant !== 'object') return restaurant;
  return {
    ...restaurant,
    isOpen: restaurant.unmanaged ? false : restaurant.isOpen,
    cuisines: Array.isArray(restaurant.cuisines)
      ? restaurant.cuisines
      : Array.isArray(restaurant.cuisineTypes)
        ? restaurant.cuisineTypes
        : [],
    bannerImage: restaurant.bannerImage || restaurant.imageUrl || '',
    contact: restaurant.contact || (restaurant.phone ? { phone: restaurant.phone } : undefined),
    ...(typeof restaurant.costForTwo === 'number'
      ? { costForTwo: paiseToRupees(restaurant.costForTwo) }
      : {}),
    ...(typeof restaurant.deliveryFee === 'number'
      ? { deliveryFee: paiseToRupees(restaurant.deliveryFee) }
      : {}),
  };
}

function adaptMenuItemForCustomer(item) {
  if (!item || typeof item !== 'object') return item;
  const canonicalId = item.itemId || item.id;
  return {
    ...item,
    id: item.id || canonicalId,
    itemId: canonicalId,
    price: paiseToRupees(item.price),
  };
}

function adaptPaymentForCustomer(payment) {
  if (!payment || typeof payment !== 'object') return payment;
  return {
    ...payment,
    amount: paiseToRupees(payment.amount),
    refunds: Array.isArray(payment.refunds)
      ? payment.refunds.map((refund) => ({
          ...refund,
          amount: paiseToRupees(refund.amount),
        }))
      : [],
  };
}

function adaptOrderForCustomer(order) {
  if (!order || typeof order !== 'object') return order;
  const pricing = order.pricing || {};
  return {
    ...order,
    items: Array.isArray(order.items)
      ? order.items.map((item) => ({ ...item, price: paiseToRupees(item.price) }))
      : [],
    ...(order.payment && typeof order.payment === 'object'
      ? { payment: adaptPaymentForCustomer(order.payment) }
      : {}),
    pricing: {
      ...pricing,
      subtotal: paiseToRupees(pricing.subtotal),
      deliveryFee: paiseToRupees(pricing.deliveryFee),
      tax: paiseToRupees(pricing.tax),
      total: paiseToRupees(pricing.total),
    },
  };
}

class ApiClient {
  constructor(baseUrl = '') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  getToken() {
    const token = getToken();
    if (token) return token;
    try {
      return localStorage.getItem('zaykaa_token') || null;
    } catch {
      return null;
    }
  }

  getCurrentUser() {
    return getUser();
  }

  negotiateUrl(endpoint) {
    if (endpoint.startsWith('http')) return endpoint;
    const normalized = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    if (!this.baseUrl) return normalized;
    if (normalized.startsWith(`${this.baseUrl}/`) || normalized === this.baseUrl) {
      return normalized;
    }
    return `${this.baseUrl}${normalized}`;
  }

  async request(endpoint, options = {}) {
    const { rawEnvelope = false, ...fetchOptions } = options;
    const url = this.negotiateUrl(endpoint);
    const headers = { Accept: 'application/json', ...(fetchOptions.headers || {}) };
    const token = this.getToken();
    if (token && !headers.Authorization) headers.Authorization = `Bearer ${token}`;
    if (fetchOptions.body && typeof fetchOptions.body === 'object' && !(fetchOptions.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      fetchOptions.body = JSON.stringify(fetchOptions.body);
    }

    try {
      const response = await fetch(url, { ...fetchOptions, headers });
      let json = null;
      const text = await response.text();
      if (text) {
        try {
          json = JSON.parse(text);
        } catch {
          // Non-JSON bodies are usually proxy/HTML error pages. `extractErrorMessage`
          // replaces them with a short, user-safe message below.
          json = null;
        }
      }

      if (!response.ok) {
        const isAuthCredentialAttempt =
          url.includes('/auth/login') || url.includes('/auth/register');
        if (response.status === 401 && token && !isAuthCredentialAttempt) {
          clearSession();
          try {
            localStorage.removeItem('zaykaa_token');
          } catch {
            // storage can be unavailable
          }
          showToast('Session expired. Please sign in again.', 'error');
          window.dispatchEvent(new CustomEvent('zaykaa:session-expired'));
        }
        const error = new Error(extractErrorMessage(json, response.status));
        error.status = response.status;
        error.code = json?.error?.code || 'API_ERROR';
        error.details = json?.error?.details || null;
        error.response = json;
        throw error;
      }

      if (rawEnvelope) return json;
      return json?.data !== undefined ? json.data : json;
    } catch (err) {
      if (!err.status && err.name === 'TypeError') {
        err.message = 'Unable to connect to server. Please check your network connection.';
        err.code = 'NETWORK_ERROR';
      }
      throw err;
    }
  }

  get(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: 'GET' });
  }

  post(endpoint, body, options = {}) {
    return this.request(endpoint, { ...options, method: 'POST', body });
  }

  put(endpoint, body, options = {}) {
    return this.request(endpoint, { ...options, method: 'PUT', body });
  }

  patch(endpoint, body, options = {}) {
    return this.request(endpoint, { ...options, method: 'PATCH', body });
  }

  delete(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: 'DELETE' });
  }

  async getRestaurants({ search, cuisine, isVeg, dietary, minRating, sortBy, page = 1, limit = 10 } = {}) {
    const query = new URLSearchParams();
    if (search) query.append('search', search.trim());
    if (cuisine && cuisine !== 'All') query.append('cuisine', cuisine.trim());
    if (isVeg) query.append('isVeg', 'true');
    if (dietary && dietary !== 'all') query.append('dietary', dietary);
    if (minRating) query.append('minRating', String(minRating));
    if (sortBy) query.append('sortBy', sortBy);
    if (page) query.append('page', page);
    if (limit) query.append('limit', limit);
    const queryString = query.toString();
    const res = await this.request(`/api/restaurants${queryString ? `?${queryString}` : ''}`, {
      rawEnvelope: true,
    });
    if (res && Array.isArray(res.data)) res.data = res.data.map(adaptRestaurantForCustomer);
    return res;
  }

  async getRestaurantById(id) {
    if (!id) throw new Error('Restaurant ID is required');
    const res = await this.request(`/api/restaurants/${encodeURIComponent(id)}`, {
      rawEnvelope: true,
    });
    if (res?.data) res.data = adaptRestaurantForCustomer(res.data);
    return res;
  }

  async getRestaurantMenu(id, { category, isVeg, dietaryType, availableOnly = true } = {}) {
    if (!id) throw new Error('Restaurant ID is required');
    const query = new URLSearchParams();
    query.append('grouped', 'true');
    if (category && category !== 'All') query.append('category', category.trim());
    if (isVeg) query.append('isVeg', 'true');
    if (dietaryType && dietaryType !== 'all') query.append('dietaryType', dietaryType);
    if (availableOnly !== undefined) query.append('availableOnly', String(availableOnly));
    const res = await this.request(
      `/api/restaurants/${encodeURIComponent(id)}/menu?${query.toString()}`,
      { rawEnvelope: true }
    );
    if (res?.data) {
      if (Array.isArray(res.data)) {
        const categories = new Map();
        for (const item of res.data) {
          const name = item.category || 'Specialties';
          if (!categories.has(name)) categories.set(name, []);
          categories.get(name).push(adaptMenuItemForCustomer(item));
        }
        res.data = {
          restaurantId: id,
          categories: Array.from(categories, ([name, items]) => ({ name, items })),
        };
      } else if (Array.isArray(res.data.categories)) {
        res.data.categories = res.data.categories.map((category) => ({
          ...category,
          items: Array.isArray(category.items)
            ? category.items.map(adaptMenuItemForCustomer)
            : [],
        }));
      }
    }
    return res;
  }

  getCustomerProfile() {
    return this.request('/api/customers/profile', { rawEnvelope: true });
  }

  updateCustomerProfile(profileData) {
    return this.request('/api/customers/profile', {
      method: 'PUT',
      body: profileData,
      rawEnvelope: true,
    });
  }

  async getCustomerOrders({ status, page = 1, limit = 10 } = {}) {
    const query = new URLSearchParams();
    if (status) query.append('status', status);
    if (page) query.append('page', page);
    if (limit) query.append('limit', limit);
    const queryString = query.toString();
    const res = await this.request(
      `/api/customers/orders${queryString ? `?${queryString}` : ''}`,
      { rawEnvelope: true }
    );
    if (res && Array.isArray(res.data)) res.data = res.data.map(adaptOrderForCustomer);
    return res;
  }

  async createOrder(orderPayload) {
    const res = await this.request('/api/orders', {
      method: 'POST',
      body: orderPayload,
      rawEnvelope: true,
    });
    if (res?.data) res.data = adaptOrderForCustomer(res.data);
    return res;
  }

  async getOrderById(id) {
    const res = await this.request(`/api/orders/${encodeURIComponent(id)}`, {
      rawEnvelope: true,
    });
    if (res?.data) res.data = adaptOrderForCustomer(res.data);
    return res;
  }

  getOrderTracking(id) {
    return this.get(`/api/orders/${encodeURIComponent(id)}/tracking`, {
      rawEnvelope: true,
    });
  }

  async cancelOrder(id, reason = '', refundChoice) {
    const res = await this.request(`/api/orders/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: { reason, ...(refundChoice ? { refundChoice } : {}) },
      rawEnvelope: true,
    });
    if (res?.data) res.data = adaptOrderForCustomer(res.data);
    return res;
  }

  // ---------------------------------------------------------------------------
  // Razorpay payments and refunds
  // ---------------------------------------------------------------------------

  getPaymentConfig() {
    return this.get('/api/payments/config');
  }

  createPaymentIntent(orderId) {
    return this.post(`/api/payments/orders/${encodeURIComponent(orderId)}/intent`, {});
  }

  async verifyPayment(orderId, payload) {
    const result = await this.post(
      `/api/payments/orders/${encodeURIComponent(orderId)}/verify`,
      payload
    );
    // The confirmation screen reuses this order immediately, so convert the
    // paise it was stored in before it is rendered.
    if (result?.order) result.order = adaptOrderForCustomer(result.order);
    if (result?.payment) result.payment = adaptPaymentForCustomer(result.payment);
    return result;
  }

  async getOrderPayment(orderId) {
    const result = await this.get(`/api/payments/orders/${encodeURIComponent(orderId)}`);
    if (result?.payment) result.payment = adaptPaymentForCustomer(result.payment);
    return result;
  }

  refundOrder(orderId, payload) {
    return this.post(
      `/api/payments/orders/${encodeURIComponent(orderId)}/refund`,
      payload
    );
  }

  // ---------------------------------------------------------------------------
  // Zaykaa Credits
  // ---------------------------------------------------------------------------

  /** Signed-in customer's credit balance and ledger, newest first. */
  getWallet({ limit = 50 } = {}) {
    const query = limit ? `?limit=${encodeURIComponent(limit)}` : '';
    return this.get(`/api/wallet${query}`);
  }

  // ---------------------------------------------------------------------------
  // Zaykaa Rescue marketplace
  // ---------------------------------------------------------------------------

  getRescueOffers({ restaurantId, limit = 50 } = {}) {
    const query = new URLSearchParams();
    if (restaurantId) query.append('restaurantId', restaurantId);
    if (limit) query.append('limit', limit);
    const suffix = query.toString();
    return this.get(`/api/rescue/offers${suffix ? `?${suffix}` : ''}`);
  }

  getRescueOffer(id) {
    return this.get(`/api/rescue/offers/${encodeURIComponent(id)}`);
  }

  reserveRescueOffer(id) {
    return this.post(`/api/rescue/offers/${encodeURIComponent(id)}/reserve`, {});
  }

  confirmRescuePayment(id) {
    return this.post(`/api/rescue/offers/${encodeURIComponent(id)}/confirm`, {});
  }

  getMyRescueQueue() {
    return this.get('/api/rescue/mine');
  }

  updateMyRescueSettings(payload) {
    return this.patch('/api/rescue/settings', payload);
  }

  confirmRescueListing(id) {
    return this.post(`/api/rescue/offers/${encodeURIComponent(id)}/confirm-listing`, {});
  }

  withdrawRescueOffer(id) {
    return this.post(`/api/rescue/offers/${encodeURIComponent(id)}/withdraw`, {});
  }

  collectRescueOffer(id, code) {
    return this.post(`/api/rescue/offers/${encodeURIComponent(id)}/collect`, { code });
  }

  // ---------------------------------------------------------------------------
  // Verified ratings and reviews
  // ---------------------------------------------------------------------------

  getReviewEligibility(orderId) {
    return this.get(`/api/reviews/eligibility/${encodeURIComponent(orderId)}`, {
      rawEnvelope: true,
    });
  }

  getOrderReviews(orderId) {
    return this.get(`/api/reviews/order/${encodeURIComponent(orderId)}`, {
      rawEnvelope: true,
    });
  }

  getMyReviews() {
    return this.get('/api/reviews/me', { rawEnvelope: true });
  }

  createReview(payload) {
    return this.post('/api/reviews', payload, { rawEnvelope: true });
  }

  updateReview(reviewId, payload) {
    return this.patch(`/api/reviews/${encodeURIComponent(reviewId)}`, payload, {
      rawEnvelope: true,
    });
  }

  replyToReview(reviewId, message) {
    return this.post(
      `/api/reviews/${encodeURIComponent(reviewId)}/reply`,
      { message },
      { rawEnvelope: true }
    );
  }

  getRestaurantReviews(restaurantId, { page = 1, limit = 10, sortBy = 'recent' } = {}) {
    const query = new URLSearchParams();
    query.append('page', page);
    query.append('limit', limit);
    query.append('sortBy', sortBy);
    return this.get(
      `/api/reviews/restaurant/${encodeURIComponent(restaurantId)}?${query.toString()}`,
      { rawEnvelope: true }
    );
  }

  async register({ name, email, password, phone, role = 'customer' }) {
    const res = await this.request('/api/auth/register', {
      method: 'POST',
      body: { name, email, password, phone, role },
      rawEnvelope: true,
    });
    if (res?.data?.token) {
      setSession(res.data.token, res.data.user);
      try {
        localStorage.setItem('zaykaa_token', res.data.token);
      } catch {
        // storage can be unavailable
      }
    }
    return res;
  }

  async login({ email, password }) {
    const res = await this.request('/api/auth/login', {
      method: 'POST',
      body: { email, password },
      rawEnvelope: true,
    });
    if (res?.data?.token) {
      setSession(res.data.token, res.data.user);
      try {
        localStorage.setItem('zaykaa_token', res.data.token);
      } catch {
        // storage can be unavailable
      }
    }
    return res;
  }

  getMe() {
    return this.request('/api/auth/me', { rawEnvelope: true });
  }

  requestPasswordReset(email) {
    return this.post('/api/auth/forgot-password', { email }, { rawEnvelope: true });
  }

  resetPassword({ email, code, password }) {
    return this.post(
      '/api/auth/reset-password',
      { email, code, password },
      { rawEnvelope: true }
    );
  }

  // ---------------------------------------------------------------------------
  // Restaurant owner portal
  // ---------------------------------------------------------------------------

  getMyRestaurant() {
    return this.get('/api/restaurants/mine');
  }

  createRestaurant(payload) {
    return this.post('/api/restaurants', payload);
  }

  updateMyRestaurant(payload) {
    return this.put('/api/restaurants/mine', payload);
  }

  getOwnerMenu(restaurantId) {
    return this.get(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`);
  }

  createMenuItem(restaurantId, payload) {
    return this.post(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`, payload);
  }

  updateMenuItem(restaurantId, itemId, payload) {
    return this.put(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu/${encodeURIComponent(itemId)}`,
      payload
    );
  }

  setMenuItemAvailability(restaurantId, itemId, isAvailable) {
    return this.patch(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu/${encodeURIComponent(itemId)}/availability`,
      { isAvailable }
    );
  }

  deleteMenuItem(restaurantId, itemId) {
    return this.delete(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu/${encodeURIComponent(itemId)}`
    );
  }

  getRestaurantOrders(restaurantId) {
    return this.get(`/api/orders/restaurant/${encodeURIComponent(restaurantId)}`);
  }

  updateOrderStatus(orderId, status) {
    return this.patch(`/api/orders/${encodeURIComponent(orderId)}/status`, { status });
  }

  // ---------------------------------------------------------------------------
  // Delivery partner portal
  // ---------------------------------------------------------------------------

  getPartnerProfile() {
    return this.get('/api/partners/me');
  }

  createPartnerProfile(payload) {
    return this.post('/api/partners', payload);
  }

  updatePartnerProfile(payload) {
    return this.put('/api/partners/profile', payload);
  }

  setPartnerAvailability(isAvailable) {
    return this.patch('/api/partners/availability', { isAvailable });
  }

  updatePartnerLocation(latitude, longitude) {
    return this.patch('/api/partners/location', { latitude, longitude });
  }

  getPartnerDashboard() {
    return this.get('/api/partners/dashboard');
  }

  getPartnerAvailableOrders() {
    return this.get('/api/partners/orders/available');
  }

  getPartnerActiveOrder() {
    return this.get('/api/partners/orders/active');
  }

  getPartnerHistory() {
    return this.get('/api/partners/orders/history');
  }

  acceptPartnerOrder(orderId) {
    return this.patch(`/api/partners/orders/${encodeURIComponent(orderId)}/accept`);
  }

  confirmPartnerPickup(orderId) {
    return this.patch(`/api/partners/orders/${encodeURIComponent(orderId)}/pickup`);
  }

  markPartnerOutForDelivery(orderId) {
    return this.patch(`/api/partners/orders/${encodeURIComponent(orderId)}/out-for-delivery`);
  }

  completePartnerDelivery(orderId, otp) {
    return this.patch(`/api/partners/orders/${encodeURIComponent(orderId)}/deliver`, { otp });
  }

  // ---------------------------------------------------------------------------
  // Admin control centre
  // ---------------------------------------------------------------------------

  getAdminOverview() {
    return this.get('/api/admin/overview', { rawEnvelope: true });
  }

  getAdminUsers({ role, search, page = 1, limit = 25 } = {}) {
    const query = new URLSearchParams();
    if (role) query.append('role', role);
    if (search) query.append('search', search);
    query.append('page', page);
    query.append('limit', limit);
    return this.get(`/api/admin/users?${query.toString()}`, { rawEnvelope: true });
  }

  getAdminSubjects({ type, search } = {}) {
    const query = new URLSearchParams();
    if (type) query.append('type', type);
    if (search) query.append('search', search);
    return this.get(`/api/admin/subjects?${query.toString()}`, { rawEnvelope: true });
  }

  getAdminDossier(subjectType, subjectId) {
    return this.get(
      `/api/admin/dossier/${encodeURIComponent(subjectType)}/${encodeURIComponent(subjectId)}`,
      { rawEnvelope: true }
    );
  }

  getAdminPaymentOrders({ status, search, page = 1, limit = 25 } = {}) {
    const query = new URLSearchParams();
    if (status) query.append('status', status);
    if (search) query.append('search', search);
    query.append('page', page);
    query.append('limit', limit);
    return this.get(`/api/admin/payment-orders?${query.toString()}`, { rawEnvelope: true });
  }

  getAdminComplaints({ status, subjectType, subjectId, severity, page = 1, limit = 25 } = {}) {
    const query = new URLSearchParams();
    if (status) query.append('status', status);
    if (subjectType) query.append('subjectType', subjectType);
    if (subjectId) query.append('subjectId', subjectId);
    if (severity) query.append('severity', severity);
    query.append('page', page);
    query.append('limit', limit);
    return this.get(`/api/admin/complaints?${query.toString()}`, { rawEnvelope: true });
  }

  updateAdminComplaint(complaintId, payload) {
    return this.patch(`/api/admin/complaints/${encodeURIComponent(complaintId)}`, payload, {
      rawEnvelope: true,
    });
  }

  getAdminSuspensions({ status, subjectType, subjectId, page = 1, limit = 25 } = {}) {
    const query = new URLSearchParams();
    if (status) query.append('status', status);
    if (subjectType) query.append('subjectType', subjectType);
    if (subjectId) query.append('subjectId', subjectId);
    query.append('page', page);
    query.append('limit', limit);
    return this.get(`/api/admin/suspensions?${query.toString()}`, { rawEnvelope: true });
  }

  createAdminSuspension(payload) {
    return this.post('/api/admin/suspensions', payload, { rawEnvelope: true });
  }

  liftAdminSuspension(suspensionId, reason) {
    return this.post(
      `/api/admin/suspensions/${encodeURIComponent(suspensionId)}/lift`,
      { reason },
      { rawEnvelope: true }
    );
  }

  getAdminAppeals({ status, page = 1, limit = 25 } = {}) {
    const query = new URLSearchParams();
    if (status) query.append('status', status);
    query.append('page', page);
    query.append('limit', limit);
    return this.get(`/api/admin/appeals?${query.toString()}`, { rawEnvelope: true });
  }

  decideAdminAppeal(appealId, payload) {
    return this.post(
      `/api/admin/appeals/${encodeURIComponent(appealId)}/decision`,
      payload,
      { rawEnvelope: true }
    );
  }

  getAdminAuditLogs({ targetType, targetId, action, page = 1, limit = 25 } = {}) {
    const query = new URLSearchParams();
    if (targetType) query.append('targetType', targetType);
    if (targetId) query.append('targetId', targetId);
    if (action) query.append('action', action);
    query.append('page', page);
    query.append('limit', limit);
    return this.get(`/api/admin/audit-logs?${query.toString()}`, { rawEnvelope: true });
  }

  getAdminDeliveryBoard() {
    return this.get('/api/admin/delivery/board', { rawEnvelope: true });
  }

  getAdminDeliverySuggestions(orderId) {
    return this.get(
      `/api/admin/delivery/orders/${encodeURIComponent(orderId)}/suggestions`,
      { rawEnvelope: true }
    );
  }

  assignAdminDelivery(orderId, partnerId, reason) {
    return this.post(
      `/api/admin/delivery/orders/${encodeURIComponent(orderId)}/assign`,
      { partnerId, reason },
      { rawEnvelope: true }
    );
  }

  // ---------------------------------------------------------------------------
  // Complaints and the suspension appeal path (any signed-in account)
  // ---------------------------------------------------------------------------

  fileComplaint(payload) {
    return this.post('/api/complaints', payload, { rawEnvelope: true });
  }

  getMyComplaints() {
    return this.get('/api/complaints/me', { rawEnvelope: true });
  }

  getComplaint(complaintId) {
    return this.get(`/api/complaints/${encodeURIComponent(complaintId)}`, {
      rawEnvelope: true,
    });
  }

  getMyAppeal() {
    return this.get('/api/appeals/me', { rawEnvelope: true });
  }

  submitAppeal(payload) {
    return this.post('/api/appeals', payload, { rawEnvelope: true });
  }

  // ---------------------------------------------------------------------------
  // Support assistant (provider-agnostic with a rule-based fallback)
  // ---------------------------------------------------------------------------

  getSupportStatus() {
    return this.get('/api/support/status', { rawEnvelope: true });
  }

  getSupportConversations() {
    return this.get('/api/support/conversations', { rawEnvelope: true });
  }

  getSupportConversation(conversationId) {
    return this.get(`/api/support/conversations/${encodeURIComponent(conversationId)}`, {
      rawEnvelope: true,
    });
  }

  startSupportConversation(payload = {}) {
    return this.post('/api/support/conversations', payload, { rawEnvelope: true });
  }

  sendSupportMessage(conversationId, message) {
    return this.post(
      `/api/support/conversations/${encodeURIComponent(conversationId)}/messages`,
      { message },
      { rawEnvelope: true }
    );
  }

  escalateSupportConversation(conversationId, payload = {}) {
    return this.post(
      `/api/support/conversations/${encodeURIComponent(conversationId)}/escalate`,
      payload,
      { rawEnvelope: true }
    );
  }

  logout() {
    clearSession();
    try {
      localStorage.removeItem('zaykaa_token');
    } catch {
      // storage can be unavailable
    }
  }
}

export const api = new ApiClient();
export { ApiClient };
export default api;

// Client: Unified fetch wrapper that injects Bearer token and parses standard response envelope.
