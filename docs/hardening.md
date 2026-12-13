# Operations & Hardening Runbook

Phase 6 hardens the single free Render instance without adding paid services or
new dependencies. Everything here is in-process and designed for one instance.

## Request protection

| Surface | Limit | Window | Notes |
| --- | --- | --- | --- |
| All `/api/*` | 600 | 60s | Global backstop per IP/account |
| Register / login / password reset | 30 | 60s | Credential guessing |
| `POST /api/orders` | 30 | 60s | Order placement |
| Payment intent / verify / refund | 60 | 60s | Provider calls |
| `/api/support/*` | 60 | 60s | Assistant and messages |

Limiters key on the client IP. The key generator prefers an authenticated
`req.user.id` when one is already attached, but the current mounts run before
authentication, so in production every bucket is per IP.
`429` responses include `Retry-After`, `RateLimit-Limit`, `RateLimit-Remaining`
and `RateLimit-Reset`. Buckets are fixed-window, pruned lazily, and capped at
5,000 tracked keys so a flood of unique IPs cannot grow memory without bound.

Render terminates TLS and forwards the client address. `app.js` sets
`trust proxy` to one hop (`TRUST_PROXY_HOPS`, default `1`) so `req.ip` is the
browser rather than the proxy. Change it only if you add or remove a proxy.

Body parsing is capped at **256 KB** for JSON and **64 KB** for URL-encoded
forms. No route accepts uploads or large documents; images are URLs.

Every response also carries `X-Content-Type-Options`, `Referrer-Policy`,
`X-Frame-Options`, and a `Permissions-Policy` that allows geolocation for this
origin only while denying camera and microphone. `Strict-Transport-Security` is
sent only when `NODE_ENV=production`, so local HTTP testing is unaffected.

## Structured logs

Every `/api/*` response writes one JSON line:

```json
{"level":"info","time":"2026-12-04T08:25:13.677Z","requestId":"9b46…","method":"GET","path":"/api/health","status":200,"durationMs":58,"ip":"203.0.113.9","userId":null}
```

The same id is returned in the `X-Request-Id` header (an inbound id is reused),
so a browser error can be matched to a log line. Static assets are not logged.

## Health check

`GET /api/health` returns `200` when MongoDB answers a ping and `503` when it
does not:

```json
{
  "success": true,
  "status": "ok",
  "message": "Zaykaa API is running",
  "database": "connected",
  "environment": "production",
  "version": "1.0.0",
  "commit": "a33628f…",
  "uptimeSeconds": 4312,
  "timestamp": "2026-12-04T08:25:13.676Z"
}
```

`commit` comes from `RENDER_GIT_COMMIT`, so you can confirm the live release
from a single curl. Render's health check and the keep-alive ping both use this
endpoint.

## Graceful shutdown

On `SIGTERM` / `SIGINT` the server stops accepting connections, closes idle
keep-alive sockets, waits for in-flight requests, closes MongoDB, then exits.
A 10-second watchdog forces exit so a hung socket cannot block a deploy.
`unhandledRejection` and `uncaughtException` are logged and routed through the
same shutdown path instead of leaving a half-broken process serving traffic.

## Payment safety

- **Intent idempotency:** intent creation is serialised per order, so two
  simultaneous clicks share one Razorpay order.
- **Refund idempotency:** `POST /api/payments/orders/:id/refund` accepts an
  optional `idempotencyKey` (max 100 chars). Replaying it returns the original
  refund without another provider call. The admin console generates a fresh key
  each time the refund dialog opens.
- **Refund reconciliation:** refunds start as `Processing` / `Refund Pending`.
  A `refund.processed` or `refund.failed` webhook finalises them. If the webhook
  is missed, a sweep runs every 15 minutes
  (`REFUND_RECONCILE_INTERVAL_MS` overrides this) and asks Razorpay for the
  current state. Admins can trigger it immediately:

  ```bash
  curl -X POST https://<service>.onrender.com/api/payments/reconcile \
    -H "Authorization: Bearer <admin-token>"
  ```

- **Browser support preflight:** Razorpay Checkout cannot render inside
  Instagram, Facebook, Messenger, LINE, WeChat, Snapchat, Opera Mini, UC Browser
  or a generic in-app WebView, and it requires HTTPS outside localhost.
  `frontend/src/lib/paymentBrowser.js` detects both cases before the payment
  sheet opens, tells the customer to choose **Open in browser**, and leaves the
  created order saved as unpaid. `frontend/src/lib/razorpay.js` enforces the
  same guard for the My Orders retry path.
- **Readable upstream failures:** `frontend/src/lib/api.js` never renders a
  proxy's raw HTML body. Non-JSON `5xx` responses become a short message
  (`Our server is waking up or temporarily unavailable…`), and the restaurant
  menu dialog offers **Try again**.

## Free-tier keep-alive

Render gives 750 instance-hours per month. The backend self-ping is limited to
**07:00–23:00 IST** by default (`KEEP_ALIVE_START_HOUR`, `KEEP_ALIVE_END_HOUR`,
`KEEP_ALIVE_TIME_ZONE`), which uses ~496 hours/month. A 24/7 ping uses ~744
hours and leaves no room for deploys, so the next deploy can exhaust the quota
and suspend the service. Set `KEEP_ALIVE_ALWAYS=true` only on a paid plan.

## Dialog accessibility

`frontend/src/lib/useDialogA11y.js` moves focus into a dialog, traps
Tab / Shift+Tab, closes on Escape, and restores focus to the trigger. It is
used by the customer order-tracking dialog, its nested cancellation
confirmation (which takes the keyboard while open), the courier OTP handover
dialog and the admin refund dialog. Map controls expose `aria-label`s and grow
to a 44 px touch target on coarse pointers.

## Runbook

**Site returns 503 / health is degraded**
1. `curl https://<service>.onrender.com/api/health` and check `database`.
2. Atlas → Network Access must allow `0.0.0.0/0` for Render's egress IPs.
3. Confirm `MONGODB_URI` is the `mongodb+srv://…` string, not a dashboard URL.
4. Redeploy after fixing the environment variable.

**Site returns 502 with `x-render-routing: no-deploy` or hangs**
1. This is Render, not Express: the service has no active instance.
2. Open Render → the service → **Events**. Check whether the latest deploy
   failed or the free instance-hour quota is exhausted.
3. Quota exhausted: upgrade to a paid instance or wait for the monthly reset.
4. Deploy failed: read the build log, fix it, then **Deploy latest commit**.
5. Confirm the live commit with `curl /api/health | jq .commit`.

**A customer sees "browser is not supported" from Razorpay**
1. They opened the site inside Instagram/Facebook/WhatsApp/Messenger or another
   in-app browser. Ask them to use the app menu → **Open in browser**.
2. On a phone using a LAN address over `http://`, open the HTTPS Render URL
   instead; Razorpay requires a secure context.
3. For "Razorpay is taking too long to load", check for an ad blocker or DNS
   filter blocking `checkout.razorpay.com`.
4. Confirm the deployment has `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`:
   `curl https://<service>.onrender.com/api/payments/config` should return
   `"enabled": true`.

**Users report "too many requests"**
- `429` is expected under abuse. Check the `Retry-After` header.
- If it happens to normal users, confirm `trust proxy` is still correct;
  otherwise everyone shares the proxy IP and one bucket.

**A refund is stuck in Refund Pending**
1. Check the Razorpay dashboard for the refund id.
2. `POST /api/payments/reconcile` as an admin.
3. If Razorpay reports `failed`, the order becomes refundable again; issue a
   new refund with a fresh idempotency key.

**Deploy looks stale**
1. `curl /api/health` and compare `commit` with the latest `git log -1`.
2. If they differ, open Render → **Deploy latest commit** and wait for the
   health check to pass. Render can miss bursts of pushes, so a push alone is
   not proof that the new commit is live.
3. Hard-refresh the browser; portal bundles are content-hashed.

**Server did not shut down cleanly**
- The watchdog exits after 10 seconds with code 1. Check the last log line for
  the signal and any in-flight request id.

## Verification

```bash
cd backend && npm test     # 437 tests
cd frontend && npm run build
curl -i http://localhost:3000/api/health
```

Expected: all tests pass, the build is clean, and the health response includes
`database`, `version`, `commit` and an `X-Request-Id` header.

<!-- Reference: Summarizes HTTP security headers, rate limiting, and operational safeguards -->
