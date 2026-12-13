# Payments & Refunds

Zaykaa uses **Razorpay** for online payments. The integration is real: the server
creates the Razorpay order, verifies the checkout signature, and confirms the
payment with Razorpay before an order is treated as paid. There is no mock
payment path.

Test mode (`rzp_test_...` keys) moves no real money. The same code works in live
mode after swapping the two environment variables.

## Configuration

Add these to `backend/.env` (git-ignored):

```
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=...
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `RAZORPAY_KEY_ID` | yes | Publishable key id, also sent to the browser checkout |
| `RAZORPAY_KEY_SECRET` | yes | Server-only secret used to sign/verify payments |
| `RAZORPAY_WEBHOOK_SECRET` | only for webhooks | Verifies the `X-Razorpay-Signature` header |

Payments are **disabled** until both key values exist. In that state
`POST /api/payments/orders/:id/intent` returns `503 PAYMENTS_NOT_CONFIGURED`
and the checkout shows a clear message. The secret is never sent to the client
and never logged.

For Render, add the same three variables in **Environment**. `render.yaml`
already declares them with `sync: false`.

When moving to live keys, allowlist the site domain for the checkout
`callback_url` under **Account & Settings → Payment Pages / Allowed Domains** in
the Razorpay dashboard; test mode does not require it.

## Checkout flow

```
Customer checkout
  POST /api/orders                    → order created, payment.status = Pending
  POST /api/payments/orders/:id/intent → Razorpay order created (server-side)
  Razorpay Checkout (browser)          → UPI / card / netbanking
  POST /api/payments/orders/:id/verify → HMAC checked + Razorpay payment fetched
                                        payment.status = Paid
```

The order is created before payment so the cart cannot be charged twice. If the
customer dismisses Razorpay, the order stays **Pending** and a **Pay ₹** button
appears in **My Orders** to retry the same Razorpay order.

Card and in-page UPI flows return through Checkout's `handler`. Netbanking and
some wallet/UPI flows navigate the whole tab, so Checkout is also given a
`callback_url` pointing at `/api/payments/callback?orderId=...`. Razorpay appends
`razorpay_order_id`, `razorpay_payment_id` and `razorpay_signature`; the route
accepts GET or POST, forwards them to `/customer/payment-callback`, and that
page performs the same server-side verification before showing success. This
keeps redirect payments from being captured by Razorpay while the Zaykaa order
stays stuck on Pending.

A browser response alone is never trusted. Verification requires:

1. `razorpay_order_id` matches the stored Razorpay order.
2. HMAC-SHA256(`orderId|paymentId`, key secret) matches `razorpay_signature`.
3. Razorpay reports the payment as `captured` or `authorized`.
4. The paid amount and currency match the order total.

## Payment statuses

| Status | Meaning |
| --- | --- |
| `Pending` | Order created, not paid |
| `Paid` | Verified by signature and Razorpay |
| `Failed` | Razorpay reported a failed attempt; retry is allowed |
| `Refund Pending` | Paid order was cancelled/rejected; admin refund owed |
| `Partially Refunded` | Some amount returned |
| `Refunded` | Fully returned |

Rejecting or cancelling a paid order automatically moves it to
**Refund Pending**. Nothing refunds automatically: a human decides.

## Endpoints

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| GET | `/api/payments/config` | signed in | Provider, mode, key id; never the secret |
| POST | `/api/payments/orders/:orderId/intent` | owning customer | Create/reuse a Razorpay order |
| POST | `/api/payments/orders/:orderId/verify` | owning customer | Verify signature and mark paid |
| GET | `/api/payments/orders/:orderId` | participants/admin | Payment status |
| POST | `/api/payments/orders/:orderId/refund` | admin | Refund with a mandatory reason |
| POST | `/api/payments/reconcile` | admin | Re-check refunds stuck in `Processing` with Razorpay |
| GET/POST | `/api/payments/callback` | Razorpay redirect | Forward redirect payments to the customer page |
| POST | `/api/payments/webhook` | Razorpay signature | `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed` |

Admins also list payable orders at `GET /api/admin/payment-orders`
(`status=refund_pending|paid|unpaid|refunded`) and act on them from
**/admin/payments**.

## Refunds

- Admin only; the route is guarded by the `admin` role and the service re-checks it.
- A reason of at least 5 characters is mandatory and stored on the refund.
- The amount can be partial or full, is capped at the captured amount minus
  previous refunds, and is sent to Razorpay in paise.
- Each refund stores the Razorpay refund id, amount, status, admin identity and
  timestamp on the order, and writes a `payment.refund_created` entry to the
  append-only audit log.
- There is no delete route for payments, refunds or audit records.

### Idempotency

Intent creation is serialised per order: two simultaneous `intent` calls share
one Razorpay order instead of creating two. Refund requests accept an optional
`idempotencyKey` (max 100 chars); replaying the same key returns the original
refund without calling Razorpay again. The admin console generates one key per
refund dialog, so a double-click or network retry cannot move money twice.

### Stuck refunds

Razorpay returns new refunds as `pending`. The order shows them as
`Processing` and `Refund Pending` until a `refund.processed` / `refund.failed`
webhook arrives. If that webhook is missed, the server sweeps pending refunds
every 15 minutes (`REFUND_RECONCILE_INTERVAL_MS` overrides the interval) and
asks Razorpay for the current state. Admins can trigger the same sweep with
`POST /api/payments/reconcile`.

## Webhook (optional)

1. Razorpay Dashboard → **Account & Settings → Webhooks → Add New Webhook**.
2. URL: `https://<your-service>.onrender.com/api/payments/webhook`
3. Secret: any strong value; set the same value as `RAZORPAY_WEBHOOK_SECRET`.
4. Events: `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`.

Webhooks are authenticated by the signature over the **raw** request body, so
`app.js` keeps the raw bytes only for this route. Without
`RAZORPAY_WEBHOOK_SECRET` the endpoint returns `503 WEBHOOK_NOT_CONFIGURED`
instead of accepting unsigned events.

## Test mode

Use Razorpay's test credentials:

| Method | Value |
| --- | --- |
| Card | `4111 1111 1111 1111`, any future expiry, any CVV |
| OTP | `1234` (or the OTP shown in test mode) |
| UPI | any Razorpay test UPI handle offered by the checkout |

No money moves and no bank account or KYC is required for test keys.

**Refund balance:** a test account's balance is net of Razorpay's fee and GST, so
refunding the full captured amount can fail with `invalid request sent`. Refund
a smaller amount (the fee is not refundable in test mode) or add refund credits
in the dashboard. Zaykaa turns that provider rejection into a clear
`REFUND_REJECTED_BY_PROVIDER` message instead of the raw provider text.

**Refund status:** Razorpay returns new refunds as `pending`. The order shows
them as `Processing` and `Refund Pending` and only becomes `Partially Refunded`
/ `Refunded` when the `refund.processed` webhook (or the reconciliation sweep)
reports success.

## Limits

- Amounts are integer **paise** everywhere on the server; rupees only exist in
  the UI.
- One Razorpay payment can pay one order.
- A paid order cannot be paid again; a different payment id is rejected.
- Refund API calls are synchronous, but Razorpay may settle them asynchronously;
  the webhook keeps the order in sync.

<!-- Reference: Covers Razorpay order creation, signature verification, and browser preflight checks -->
