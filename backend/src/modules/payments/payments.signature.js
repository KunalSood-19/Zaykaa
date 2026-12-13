/**
 * @file payments.signature.js
 * @description HMAC verification for Razorpay checkout and webhook payloads.
 *
 * The signature is the only proof that a browser callback or webhook actually
 * came from Razorpay. It must be checked server-side with a timing-safe compare.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Razorpay signs checkout payments as HMAC-SHA256(`${orderId}|${paymentId}`).
 *
 * @param {{ orderId: string, paymentId: string, secret: string }} input
 * @returns {string} lowercase hex digest
 */
export function createPaymentSignature({ orderId, paymentId, secret }) {
  if (!orderId || !paymentId || !secret) {
    throw new Error('orderId, paymentId and secret are required to sign a payment');
  }
  return createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

/**
 * Compares two hex strings without leaking timing information.
 *
 * @param {string} expected
 * @param {string} received
 * @returns {boolean}
 */
function safeEqual(expected, received) {
  const left = Buffer.from(String(expected), 'utf8');
  const right = Buffer.from(String(received), 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Verifies a Razorpay checkout callback.
 *
 * @param {{ orderId: string, paymentId: string, signature: string, secret: string }} input
 * @returns {boolean}
 */
export function verifyPaymentSignature({ orderId, paymentId, signature, secret }) {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expected = createPaymentSignature({ orderId, paymentId, secret });
  return safeEqual(expected, signature);
}

/**
 * Razorpay signs webhook bodies as HMAC-SHA256(rawBody) using the webhook secret.
 *
 * @param {{ rawBody: string|Buffer, signature: string, secret: string }} input
 * @returns {boolean}
 */
export function verifyWebhookSignature({ rawBody, signature, secret }) {
  if (!rawBody || !signature || !secret) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqual(expected, signature);
}

// End of payments.signature.js

// Security: Performs constant-time HMAC SHA-256 verification for Razorpay signatures.
