/**
 * @file rescue.js
 * @description Cancellation refund percentages, rescue pricing and wallet reasons.
 *
 * The policy is deliberately more generous than a normal delivery app: a
 * customer who cancels after the kitchen starts still gets 50% of the food
 * value back, and the prepared meal is offered to someone else at a discount.
 * Delivery fees and GST are never refunded because they were already consumed.
 */
import { ORDER_STATUS } from './orderStatus.js';

export const CANCELLATION_POLICY = Object.freeze({
  /** Cancelling before the kitchen accepts is free: no food was prepared. */
  FULL_REFUND_STATUSES: Object.freeze([ORDER_STATUS.PLACED]),
  /** Once the kitchen has committed, half of the food value comes back. */
  PARTIAL_REFUND_STATUSES: Object.freeze([
    ORDER_STATUS.ACCEPTED,
    ORDER_STATUS.PREPARING,
    ORDER_STATUS.READY_FOR_PICKUP,
  ]),
  CANCELLABLE_STATUSES: Object.freeze([
    ORDER_STATUS.PLACED,
    ORDER_STATUS.ACCEPTED,
    ORDER_STATUS.PREPARING,
    ORDER_STATUS.READY_FOR_PICKUP,
  ]),
  /** Only a meal that was actually cooked can be rescued by another customer. */
  RESCUE_ELIGIBLE_STATUSES: Object.freeze([
    ORDER_STATUS.PREPARING,
    ORDER_STATUS.READY_FOR_PICKUP,
  ]),
  FULL_REFUND_PERCENT: 100,
  PARTIAL_REFUND_PERCENT: 50,
  /** More than this many refunded cancellations in 30 days loses the refund. */
  MAX_REFUNDED_CANCELLATIONS_PER_30_DAYS: 3,
  REFUND_WINDOW_DAYS: 30,
});

export const RESCUE_STATUS = Object.freeze({
  /** Waiting for the kitchen to confirm the food is packed and still fresh. */
  PENDING: 'pending',
  AVAILABLE: 'available',
  RESERVED: 'reserved',
  SOLD: 'sold',
  EXPIRED: 'expired',
  WITHDRAWN: 'withdrawn',
});

export const RESCUE_POLICY = Object.freeze({
  DEFAULT_PRICE_PERCENT: 65,
  MIN_PRICE_PERCENT: 60,
  MAX_PRICE_PERCENT: 70,
  /** How long a listed rescue meal stays available to buyers. */
  WINDOW_MINUTES: 30,
  /** How long a buyer has to finish payment before the meal is released. */
  RESERVATION_MINUTES: 10,
  /** Bonus credited to the cancelling customer when their meal is rescued. */
  BONUS_PERCENT: 10,
  BONUS_CAP_PAISE: 10000,
  /** Pickup handover is the only fulfilment mode in this release. */
  FULFILMENT: 'pickup',
});

export const WALLET_REASONS = Object.freeze({
  CANCELLATION_REFUND: 'cancellation_refund',
  RESCUE_BONUS: 'rescue_bonus',
  CHECKOUT_REDEMPTION: 'checkout_redemption',
  ADMIN_ADJUSTMENT: 'admin_adjustment',
});

export const REFUND_CHOICES = Object.freeze({
  SOURCE: 'source',
  CREDITS: 'credits',
});

export const REFUND_STATE = Object.freeze({
  NONE: 'none',
  PROCESSED: 'processed',
  PENDING: 'pending',
  PROCESSING: 'processing',
  CREDITED: 'credited',
  PARTIAL: 'partially_refunded',
  FAILED: 'failed',
  REVIEW: 'review',
});

/**
 * Works out what a cancellation at a given stage is worth.
 *
 * The refund is a share of the food subtotal only: delivery was already
 * dispatched and GST is a government charge, so neither comes back.
 *
 * @param {string} status order status at the moment of cancellation
 * @param {number} subtotal food subtotal in integer paise
 * @returns {{ cancellable: boolean, refundPercent: number, refundAmount: number, rescueEligible: boolean }}
 */
export function resolveCancellationPolicy(status, subtotal) {
  const base = Number.isInteger(Number(subtotal)) && Number(subtotal) > 0 ? Number(subtotal) : 0;
  if (!CANCELLATION_POLICY.CANCELLABLE_STATUSES.includes(status)) {
    return { cancellable: false, refundPercent: 0, refundAmount: 0, rescueEligible: false };
  }
  const full = CANCELLATION_POLICY.FULL_REFUND_STATUSES.includes(status);
  const refundPercent = full
    ? CANCELLATION_POLICY.FULL_REFUND_PERCENT
    : CANCELLATION_POLICY.PARTIAL_REFUND_PERCENT;
  return {
    cancellable: true,
    refundPercent,
    refundAmount: Math.round((base * refundPercent) / 100),
    rescueEligible: CANCELLATION_POLICY.RESCUE_ELIGIBLE_STATUSES.includes(status),
  };
}


// Summary: Fair-cancel percentages plus the rescue listing and wallet policy.
