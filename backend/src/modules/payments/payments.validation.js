/**
 * @file payments.validation.js
 * @description Validation for checkout verification and refund payloads.
 */
import {
  MAX_IDEMPOTENCY_KEY_LENGTH,
  MAX_REFUND_REASON_LENGTH,
  MIN_REFUND_AMOUNT_PAISE,
  MIN_REFUND_REASON_LENGTH,
} from '../../constants/payments.js';

/**
 * @param {object} data
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validatePaymentVerification(data) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const allowed = ['razorpay_order_id', 'razorpay_payment_id', 'razorpay_signature'];

  for (const key of Object.keys(payload)) {
    if (!allowed.includes(key)) {
      errors.push({ field: key, message: `'${key}' is not an allowed verification field` });
    }
  }

  for (const key of allowed) {
    if (typeof payload[key] !== 'string' || !payload[key].trim()) {
      errors.push({ field: key, message: `${key} is required` });
    }
  }

  if (typeof payload.razorpay_signature === 'string' && payload.razorpay_signature.trim()) {
    if (!/^[a-f0-9]{64}$/i.test(payload.razorpay_signature.trim())) {
      errors.push({ field: 'razorpay_signature', message: 'razorpay_signature is not a valid HMAC' });
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * @param {object} data
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateRefund(data) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  for (const key of Object.keys(payload)) {
    if (!['amount', 'reason', 'idempotencyKey'].includes(key)) {
      errors.push({ field: key, message: `'${key}' is not an allowed refund field` });
    }
  }

  if (payload.idempotencyKey !== undefined) {
    if (typeof payload.idempotencyKey !== 'string' || !payload.idempotencyKey.trim()) {
      errors.push({ field: 'idempotencyKey', message: 'idempotencyKey must be a non-empty string' });
    } else if (payload.idempotencyKey.trim().length > MAX_IDEMPOTENCY_KEY_LENGTH) {
      errors.push({
        field: 'idempotencyKey',
        message: `idempotencyKey cannot exceed ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`,
      });
    }
  }

  if (typeof payload.reason !== 'string' || !payload.reason.trim()) {
    errors.push({ field: 'reason', message: 'A refund reason is required' });
  } else {
    const reason = payload.reason.trim();
    if (reason.length < MIN_REFUND_REASON_LENGTH) {
      errors.push({
        field: 'reason',
        message: `reason must be at least ${MIN_REFUND_REASON_LENGTH} characters`,
      });
    } else if (reason.length > MAX_REFUND_REASON_LENGTH) {
      errors.push({
        field: 'reason',
        message: `reason cannot exceed ${MAX_REFUND_REASON_LENGTH} characters`,
      });
    }
  }

  if (payload.amount !== undefined) {
    const amount = Number(payload.amount);
    if (!Number.isInteger(amount) || amount < MIN_REFUND_AMOUNT_PAISE) {
      errors.push({
        field: 'amount',
        message: `amount must be an integer in paise, at least ${MIN_REFUND_AMOUNT_PAISE}`,
      });
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Turns validation output into the error shape the central handler expects.
 *
 * @param {Array<{ field: string, message: string }>} errors
 * @returns {Error}
 */
export function validationError(errors) {
  const err = new Error(errors[0]?.message || 'Invalid request');
  err.statusCode = 400;
  err.code = 'VALIDATION_ERROR';
  err.details = errors;
  return err;
}

// End of payments.validation.js
