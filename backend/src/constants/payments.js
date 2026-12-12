/**
 * @file payments.js
 * @description Canonical payment, refund and payout vocabulary for the platform.
 *
 * Money is always stored as integer paise, never floating point rupees.
 */

export const PAYMENT_PROVIDER = 'razorpay';
export const PAYMENT_CURRENCY = 'INR';

/**
 * Payment state lives on the order document so an order can never be paid twice
 * by two different settlement records.
 */
export const PAYMENT_STATUS = Object.freeze({
  PENDING: 'Pending',
  PAID: 'Paid',
  FAILED: 'Failed',
  REFUND_PENDING: 'Refund Pending',
  PARTIALLY_REFUNDED: 'Partially Refunded',
  REFUNDED: 'Refunded',
});

/** Statuses from which an order can still be paid. */
export const PAYABLE_PAYMENT_STATUSES = Object.freeze([
  PAYMENT_STATUS.PENDING,
  PAYMENT_STATUS.FAILED,
]);

/** Provider refund states mapped into our own vocabulary. */
export const REFUND_STATUS = Object.freeze({
  PROCESSING: 'Processing',
  PROCESSED: 'Processed',
  FAILED: 'Failed',
});

/** Razorpay accepts refunds from ₹1. */
export const MIN_REFUND_AMOUNT_PAISE = 100;
export const MIN_REFUND_REASON_LENGTH = 5;
export const MAX_REFUND_REASON_LENGTH = 500;
/** Client-supplied replay token for an idempotent refund request. */
export const MAX_IDEMPOTENCY_KEY_LENGTH = 100;

/** Audit actions emitted by the payments module. */
export const PAYMENT_AUDIT_ACTIONS = Object.freeze({
  REFUND_CREATED: 'payment.refund_created',
});

// End of payments.js
