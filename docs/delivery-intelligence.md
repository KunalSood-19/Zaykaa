# Delivery Intelligence

Phase 5 adds a deterministic delivery-intelligence layer on top of the existing
order lifecycle. It never invents a number: every ETA and distance is either
computed from real coordinates or clearly labelled as a coarser fallback.

## ETA and distance engine

`backend/src/modules/delivery/intelligence.js` is a pure module (no I/O, no
clock reads) so it can be unit-tested and reused by orders, the courier portal
and the admin console.

- **Distance basis** — the engine picks the most precise available source and
  reports it honestly:
  1. `coordinates` — restaurant and customer coordinates are present
     (haversine distance).
  2. `pincode` — coordinates are missing but both pincodes match/are known.
  3. `city` — only city-level information is available.
  4. `default` — nothing usable; a conservative flat estimate is returned.
- **Trip estimate** — preparation time (based on status) + pickup travel +
  drop travel, with a small per-km allowance. Output includes
  `totalMinutes`, `remainingMinutes`, `etaAt`, `promisedAt`, `delayed`,
  `distanceKm` and `distanceBasis`.
- **Delivery promise** — every new order stores `deliveryPromise` at creation
  time so on-time performance is measured against a promise the customer could
  see, not a value recomputed later.
- **Tracking timeline** — `buildTrackingTimeline` derives the seven customer
  stages from `statusHistory`; cancelled/rejected orders keep the furthest
  stage reached instead of resetting to "Placed".
- **Dispatch scoring** — `scorePartnerForOrder` and `rankAvailableOrders`
  rank couriers/orders by readiness, age, proximity and current load. Ineligible
  couriers are returned with reasons rather than silently dropped.

## Opt-in coordinates

Coordinates are optional everywhere and are never required to place an order.

| Actor | Field | Endpoint |
| :--- | :--- | :--- |
| Restaurant | `location { latitude, longitude }` | `POST /api/restaurants`, `PUT /api/restaurants/:id` |
| Customer | `deliveryAddress.location { latitude, longitude }` | `POST /api/orders` |
| Courier | `currentLocation { latitude, longitude }` | `PATCH /api/partners/location` |

`currentLocation` is protected: profile updates reject it, and only the
dedicated location endpoint may write it. The write also records
`locationUpdatedAt` so consumers can judge freshness. Half a coordinate,
out-of-range values and unknown fields are rejected with `VALIDATION_ERROR`.

The customer checkout offers a browser geolocation opt-in; declining simply
falls back to pincode/city ETA labels. Couriers can share from the active
delivery screen (auto-refresh every 60 seconds while enabled) or from their
profile.

Restaurant owners set their kitchen pin from **Restaurant Profile → Kitchen
Location**, either by capturing the current position or by entering latitude
and longitude by hand; the pin can be removed at any time. Seeded demo
restaurants can be given approximate neighbourhood coordinates with
`backend/scripts/backfill-restaurant-locations.js` (dry-run first), which only
touches restaurants that have no pin yet.

The map is rendered with OpenStreetMap raster tiles and needs no API key. Tile
requests reveal only the viewport coordinates to OpenStreetMap; no names,
phones, order ids or account data are sent.

## Order tracking

`GET /api/orders/:id/tracking` is available to the customer who placed the
order, the fulfilling restaurant and the assigned courier. It returns:

- the stage timeline with per-stage timestamps,
- the current estimate (`etaAt`, `remainingMinutes`, `delayed`, `distanceKm`,
  `distanceBasis`),
- courier name, phone, vehicle, rating and (only during transit) last shared
  location,
- restaurant pickup details and the delivery address,
- `deliveryOtp`: the 4-digit handover code, returned **only** to the customer
  and only while the order is `Ready for Pickup`, `Picked Up` or
  `Out for Delivery`.

Courier location is deliberately withheld before pickup and after delivery.

## Live map, realtime updates and handover OTP

- The map uses OpenStreetMap raster tiles and needs no API key. It supports
  `+`/`−` zoom, double-click zoom, drag-to-pan, reset, and a "centre on
  courier" button. When the customer zooms in, the view keeps following the
  rider as new positions arrive; a manual pan is respected until the customer
  recentres.
- The courier app shares GPS every 15 seconds while sharing is on, and the
  customer tracking modal refreshes every 5 seconds while the order is active.
- Every new order gets a random 4-digit `deliveryOtp`. The customer sees it in
  the tracking modal; the rider must enter it in
  `PATCH /api/partners/orders/:id/deliver` to complete the handover. Missing or
  incorrect codes are rejected (`OTP_REQUIRED`, `INVALID_OTP`) and wrong
  attempts are counted on the order. The code is stripped from every courier
  and restaurant payload, so a rider cannot complete a delivery without the
  customer.
- Orders created before this feature (no stored OTP) remain completable, so old
  data never gets stuck.

## Courier portal

- The available pool is ranked, not merely newest-first, and each card shows
  pickup distance, time to reach, trip estimate and a "Ready now" badge.
- The dashboard reports real performance: total and today deliveries, average
  delivery minutes, on-time rate against the stored promise, and whether a
  location has been shared.
- The active delivery screen renders a live OpenStreetMap view (restaurant,
  courier, customer) with a share/pause control.

## Admin dispatch board

`/admin/delivery` shows active orders sorted with delayed ones first, the
fleet snapshot (available / busy / offline), and a per-order assignment dialog:

- ranked suggestions with score, distance, ETA and reasons,
- ineligible couriers remain visible with their reason,
- assignment requires a reason, is atomic across the order and partner
  documents, and writes `delivery.partner_assigned` to the audit log.

## Tests

- `backend/tests/delivery.intelligence.test.js` — engine maths, fallbacks and
  ranking.
- `backend/tests/delivery.location.test.js` — validation, endpoint, spoofing
  protection and order-level coordinates.
- `backend/tests/delivery.lifecycle.test.js` — tracking ownership, timeline
  states, ranked pool and dashboard metrics.
- `backend/tests/admin.delivery.test.js` — board, suggestions, atomic audited
  assignment and refusal paths.
