/**
 * @file razorpay.client.js
 * @description Minimal Razorpay REST adapter with injectable transport for tests.
 *
 * Only the three calls the platform needs are implemented: create an order,
 * fetch a payment after checkout, and refund a captured payment.
 */
const DEFAULT_BASE_URL = 'https://api.razorpay.com/v1';

function providerError(status, payload) {
  const description =
    payload?.error?.description || payload?.error?.reason || `Razorpay request failed (${status})`;
  const err = new Error(description);
  // Any provider 4xx is a client error from our point of view: the caller sent a
  // bad amount, an unknown payment id, or an unrefundable payment.
  err.statusCode = status >= 400 && status < 500 ? 400 : 502;
  err.code = status >= 400 && status < 500 ? 'RAZORPAY_REQUEST_REJECTED' : 'RAZORPAY_UNAVAILABLE';
  err.details = {
    provider: 'razorpay',
    providerStatus: status,
    providerCode: payload?.error?.code || null,
  };
  return err;
}

export class RazorpayClient {
  /**
   * @param {{ keyId?: string, keySecret?: string, baseUrl?: string, fetchImpl?: Function, timeoutMs?: number }} [options]
   */
  constructor({ keyId, keySecret, baseUrl = DEFAULT_BASE_URL, fetchImpl, timeoutMs = 15000 } = {}) {
    this.explicitKeyId = keyId;
    this.explicitKeySecret = keySecret;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  /** Read lazily so tests can set the environment after import. */
  getKeyId() {
    return (this.explicitKeyId ?? process.env.RAZORPAY_KEY_ID ?? '').trim();
  }

  getKeySecret() {
    return (this.explicitKeySecret ?? process.env.RAZORPAY_KEY_SECRET ?? '').trim();
  }

  isConfigured() {
    return Boolean(this.getKeyId() && this.getKeySecret());
  }

  getMode() {
    return this.getKeyId().startsWith('rzp_live_') ? 'live' : 'test';
  }

  /**
   * @param {string} path
   * @param {{ method?: string, body?: object }} [options]
   * @returns {Promise<object>}
   */
  async request(path, { method = 'GET', body } = {}) {
    if (!this.isConfigured()) {
      const err = new Error('Payments are not configured on this server');
      err.statusCode = 503;
      err.code = 'PAYMENTS_NOT_CONFIGURED';
      throw err;
    }

    const doFetch = this.fetchImpl || globalThis.fetch;
    const authorization = `Basic ${Buffer.from(
      `${this.getKeyId()}:${this.getKeySecret()}`
    ).toString('base64')}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response;
    try {
      response = await doFetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: authorization,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      });
    } catch {
      const err = new Error('Could not reach the payment provider. Please try again.');
      err.statusCode = 502;
      err.code = 'RAZORPAY_UNAVAILABLE';
      throw err;
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    let payload = {};
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = {};
      }
    }

    if (!response.ok) throw providerError(response.status, payload);
    return payload;
  }

  /**
   * @param {{ amount: number, currency: string, receipt: string, notes?: object }} input
   * @returns {Promise<object>}
   */
  createOrder({ amount, currency, receipt, notes }) {
    return this.request('/orders', {
      method: 'POST',
      body: { amount, currency, receipt, notes, payment_capture: 1 },
    });
  }

  /**
   * @param {string} paymentId
   * @returns {Promise<object>}
   */
  fetchPayment(paymentId) {
    return this.request(`/payments/${encodeURIComponent(paymentId)}`);
  }

  /**
   * @param {string} paymentId
   * @param {{ amount: number, notes?: object }} input
   * @returns {Promise<object>}
   */
  refund(paymentId, { amount, notes } = {}) {
    return this.request(`/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: 'POST',
      body: { ...(amount ? { amount } : {}), notes: notes || {} },
    });
  }

  /**
   * Fetches one refund so a stuck "Processing" record can be reconciled when a
   * webhook is missed.
   *
   * @param {string} paymentId
   * @param {string} refundId
   * @returns {Promise<object>}
   */
  fetchRefund(paymentId, refundId) {
    return this.request(
      `/payments/${encodeURIComponent(paymentId)}/refunds/${encodeURIComponent(refundId)}`
    );
  }
}

const defaultRazorpayClient = new RazorpayClient();
export default defaultRazorpayClient;

// End of razorpay.client.js

// Client: Encapsulates authenticated HTTP requests to the Razorpay Orders API.
