/**
 * @file razorpay.js
 * @description Loads Razorpay Checkout on demand and wraps it in a promise.
 *
 * The secret never reaches this file: only the publishable key id is used, and
 * every result is re-verified on the server.
 */
import { getPaymentBrowserWarning } from './paymentBrowser.js';

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
const SCRIPT_TIMEOUT_MS = 15000;

let loader = null;
let activeCheckout = null;
let activeReject = null;

/**
 * @returns {Promise<boolean>}
 */
export function loadRazorpayCheckout() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Razorpay requires a browser'));
  if (window.Razorpay) return Promise.resolve(true);
  if (loader) return loader;

  loader = new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      loader = null;
      reject(
        new Error(
          'Razorpay is taking too long to load. An ad blocker, DNS filter, or in-app browser may be blocking it. Try a normal browser, or pay later from My Orders.'
        )
      );
    }, SCRIPT_TIMEOUT_MS);

    const settle = (fn, value) => {
      window.clearTimeout(timer);
      fn(value);
    };

    const existing = document.querySelector(`script[src="${CHECKOUT_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => settle(resolve, true), { once: true });
      existing.addEventListener(
        'error',
        () => {
          loader = null;
          settle(reject, new Error('Could not load Razorpay Checkout'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = CHECKOUT_SRC;
    script.async = true;
    script.onload = () => settle(resolve, true);
    script.onerror = () => {
      loader = null;
      settle(reject, new Error('Could not load Razorpay Checkout'));
    };
    document.body.appendChild(script);
  });

  return loader;
}

/**
 * Closes an open Razorpay sheet and unblocks the caller waiting on it.
 *
 * Razorpay does not expose a documented close call on the instance, so the
 * container it injects is removed and the pending promise is rejected. This
 * keeps a half-open checkout from outliving the dialog that started it.
 */
export function dismissRazorpay() {
  if (activeReject) {
    const reject = activeReject;
    activeCheckout = null;
    activeReject = null;
    const err = new Error('Payment window closed');
    err.code = 'PAYMENT_CANCELLED';
    reject(err);
  }
  document.querySelectorAll('.razorpay-container').forEach((node) => node.remove());
}


/**
 * Builds the absolute URL Razorpay should return redirect-based payments to.
 *
 * The order id travels as a query parameter so the return page knows which
 * order to verify; Razorpay appends its own signed fields to the same URL.
 *
 * @param {string} orderId
 * @returns {string | undefined}
 */
export function buildPaymentCallbackUrl(orderId) {
  if (typeof window === 'undefined' || !orderId) return undefined;
  // The API route accepts both GET and POST, then forwards to the customer
  // page as a GET. Razorpay documents POST for callback URLs, while redirect
  // flows use GET, so handling both keeps the return path reliable.
  const url = new URL('/api/payments/callback', window.location.origin);
  url.searchParams.set('orderId', orderId);
  return url.toString();
}

/**
 * Opens Razorpay Checkout and resolves with the signed callback payload.
 *
 * @param {{ keyId: string, razorpayOrderId: string, amount: number, currency?: string, name?: string, description?: string, prefill?: object, notes?: object, themeColor?: string, callbackUrl?: string }} options
 * @returns {Promise<{ razorpay_order_id: string, razorpay_payment_id: string, razorpay_signature: string }>}
 */
export async function openRazorpayCheckout({
  keyId,
  razorpayOrderId,
  amount,
  currency = 'INR',
  name = 'Zaykaa',
  description = 'Food order',
  prefill = {},
  notes = {},
  themeColor = '#1f6b3b',
  callbackUrl,
}) {
  if (!keyId) throw new Error('Payments are not configured');
  if (!razorpayOrderId) throw new Error('A payment order is required');

  const browserWarning = getPaymentBrowserWarning();
  if (browserWarning) {
    const err = new Error(browserWarning);
    err.code = 'PAYMENT_BROWSER_UNSUPPORTED';
    throw err;
  }

  await loadRazorpayCheckout();

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      activeCheckout = null;
      activeReject = null;
      fn(value);
    };

    const checkout = new window.Razorpay({
      key: keyId,
      order_id: razorpayOrderId,
      amount,
      currency,
      name,
      description,
      prefill,
      notes,
      theme: { color: themeColor },
      // Netbanking (and some UPI flows) navigate the whole tab instead of
      // calling the handler, so Razorpay must send the browser back to a page
      // that can verify the signed result. Card/UPI flows still use handler.
      ...(callbackUrl ? { callback_url: callbackUrl } : {}),
      handler: (response) => finish(resolve, response),
      modal: {
        ondismiss: () => {
          const err = new Error('Payment was cancelled');
          err.code = 'PAYMENT_CANCELLED';
          finish(reject, err);
        },
      },
    });

    activeCheckout = checkout;
    activeReject = (err) => finish(reject, err);

    checkout.on('payment.failed', (response) => {
      const err = new Error(
        response?.error?.description || 'The payment failed. Please try again.'
      );
      err.code = 'PAYMENT_FAILED';
      err.details = response?.error || null;
      finish(reject, err);
    });

    checkout.open();
  });
}

/**
 * Best-effort cancel of the sheet currently on screen, if any.
 */
export function closeActiveCheckout() {
  if (activeCheckout && typeof activeCheckout.close === 'function') {
    try {
      activeCheckout.close();
    } catch {
      // Razorpay versions differ; the container removal below still applies.
    }
  }
  dismissRazorpay();
}

// End of razorpay.js

// Checkout: Dynamically loads and initializes the Razorpay Web Checkout SDK.
