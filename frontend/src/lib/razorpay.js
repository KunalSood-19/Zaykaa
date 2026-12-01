/**
 * @file razorpay.js
 * @description Loads Razorpay Checkout on demand and wraps it in a promise.
 *
 * The secret never reaches this file: only the publishable key id is used, and
 * every result is re-verified on the server.
 */
const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

let loader = null;

/**
 * @returns {Promise<boolean>}
 */
export function loadRazorpayCheckout() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Razorpay requires a browser'));
  if (window.Razorpay) return Promise.resolve(true);
  if (loader) return loader;

  loader = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${CHECKOUT_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(true), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Could not load Razorpay Checkout')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = CHECKOUT_SRC;
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => {
      loader = null;
      reject(new Error('Could not load Razorpay Checkout'));
    };
    document.body.appendChild(script);
  });

  return loader;
}

/**
 * Opens Razorpay Checkout and resolves with the signed callback payload.
 *
 * @param {{ keyId: string, razorpayOrderId: string, amount: number, currency?: string, name?: string, description?: string, prefill?: object, notes?: object, themeColor?: string }} options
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
}) {
  if (!keyId) throw new Error('Payments are not configured');
  if (!razorpayOrderId) throw new Error('A payment order is required');

  await loadRazorpayCheckout();

  return new Promise((resolve, reject) => {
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
      handler: (response) => resolve(response),
      modal: {
        ondismiss: () => {
          const err = new Error('Payment was cancelled');
          err.code = 'PAYMENT_CANCELLED';
          reject(err);
        },
      },
    });

    checkout.on('payment.failed', (response) => {
      const err = new Error(
        response?.error?.description || 'The payment failed. Please try again.'
      );
      err.code = 'PAYMENT_FAILED';
      err.details = response?.error || null;
      reject(err);
    });

    checkout.open();
  });
}
