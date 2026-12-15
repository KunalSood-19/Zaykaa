# Refunds, Zaykaa Credits and Rescue

This document describes what happens to a customer's money when they cancel,
how Zaykaa Credits work, and how a cancelled meal becomes a discounted rescue
pickup. The numbers live in `backend/src/constants/rescue.js`; nothing here is
hard-coded in the UI.

## Cancellation matrix

The refund basis is the **food subtotal only**. Delivery fees and GST were
already spent on the order and are never refunded.

| Order status when cancelled | Food value back | Meal rescuable |
| --- | --- | --- |
| `Placed` (kitchen has not accepted) | 100% | No — nothing was cooked |
| `Accepted` | 50% | No — cooking has not started |
| `Preparing` | 50% | Yes |
| `Ready for Pickup` | 50% | Yes |
| `Picked Up` or later | 0% — support only | No |

A restaurant rejection refunds 100% regardless of status.

### Refund destination

The customer chooses per cancellation:

- **Zaykaa Credits** — credited instantly to their wallet, spendable on any
  order. Preferred, because it never waits on a bank.
- **Original payment method** — a Razorpay refund to the card, UPI or netbanking
  account that paid. Banks typically take 5-7 days.

If the Razorpay refund is rejected (for example, the test account's balance is
net of fees), the order is flagged `pending` with a clear reason instead of
silently losing the money, and the amount is recorded for support to settle.

### Abuse guard

More than **3 refunded cancellations in 30 days** moves the next cancellation to
`review`: the order is still cancelled, but the refund waits for a human. The
count is on refunded cancellations, not all cancellations, so a customer who
cancels before the kitchen accepts is never penalised.

## Zaykaa Credits

Credits are stored as an append-only ledger with a running balance.

- Every credit or debit row records the reason, the related order, the amount in
  paise and the balance after the movement.
- `rescue_bonus:<offerId>` and `cancellation_refund:<orderId>` are idempotency
  keys: replaying a refund or a collection can never pay twice.
- Checkout can spend any part of the balance. The backend applies what is
  available and charges the remainder through Razorpay, so the payment intent
  always matches the reduced payable.

Credit reasons:

| Reason | When |
| --- | --- |
| `cancellation_refund` | A refund the customer sent to credits |
| `rescue_bonus` | Their cancelled meal was rescued by someone else |
| `checkout_redemption` | Credits spent on an order |
| `admin_adjustment` | Manual support correction |

## Rescue lifecycle

```
cancellation (Preparing / Ready for Pickup)
        │  offer created at 65% of food value (kitchen may set 60-70%)
        ▼
     pending ──kitchen confirms fresh──▶ available (30-minute window)
        │                                    │
        │ kitchen discards                  │ buyer reserves (10-minute hold)
        ▼                                    ▼
    withdrawn                             reserved ──payment verified──▶ pickup code
                                             │
                                             │ kitchen enters 6-digit code
                                             ▼
                                           sold
```

- **Pending** — the kitchen must confirm the food is packed and still fresh
  before anyone can buy it. A cancelled meal is never listed automatically.
- **Available** — public for 30 minutes. Guests can browse; signing in is only
  required to reserve and pay.
- **Reserved** — the buyer has 10 minutes to finish Razorpay checkout. The hold
  is an offer-level lock, so two buyers cannot buy the same meal.
- **Payment** — the server confirms the payment it finds on the pickup order and
  never trusts a client "I paid" flag. Only then is the six-digit pickup code
  revealed.
- **Sold** — the kitchen enters the customer's code at the counter. The pickup
  order moves to `Delivered`, the offer leaves the marketplace, and the
  cancelling customer earns the Rescue Bonus.

Expired listings and abandoned holds are swept on every list, reserve and
collect call: an unpaid hold releases its order and returns the meal to the
marketplace if the window has not closed. A **paid** reservation is never
released by the sweep.

Rescue orders are ordinary orders with `isRescue: true` and
`fulfilment: 'pickup'`. They carry zero delivery fee and zero GST, because the
customer collects the meal themselves.

## Rescue Bonus

When a rescued meal is collected, the customer who cancelled earns **10% of
their original food value** as credits, capped at **₹100**. It is funded by the
rescue sale and is written exactly once per offer. The cancelled order records
`cancellation.rescueStatus = 'rescued'` and the bonus amount, so the customer
sees the happy ending on their own order.

The bonus is best-effort: if the credit write fails, the kitchen handover still
succeeds. Money must never be the reason a paid customer cannot collect food.

## Kitchen settings

A kitchen can pause rescue participation, which withdraws its pending and live
offers immediately, and can set the rescue price to 60%, 65% (default) or 70% of
the original food value. Anything outside 60-70 is rejected with a validation
error, and an out-of-range value that somehow reached storage would still price
at 65% rather than below the floor.

## Configuration

| Variable | Purpose |
| --- | --- |
| `RAZORPAY_KEY_ID` | Public test/live key used by checkout |
| `RAZORPAY_KEY_SECRET` | Server-only secret for orders, verification and refunds |
| `RAZORPAY_WEBHOOK_SECRET` | Verifies `payment.*` and `refund.*` webhooks |

No rescue-specific flag is required; rescue is always on and governed by each
kitchen's settings. Secrets live only in `backend/.env` locally and the Render
environment in production, never in the repository.
