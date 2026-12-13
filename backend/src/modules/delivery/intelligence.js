/**
 * @file intelligence.js
 * @description Deterministic distance, ETA and dispatch-scoring helpers for the
 * delivery module. Everything here is pure so it can be unit tested without a
 * database, and every fallback is labelled so the UI can be honest about how
 * confident an estimate is.
 */

/** Average moving speed in km/h used for transit estimates. */
export const VEHICLE_SPEEDS_KMH = Object.freeze({
  Bicycle: 12,
  Scooter: 22,
  Motorcycle: 26,
  'Electric Vehicle': 24,
});

export const DEFAULT_SPEED_KMH = 22;
export const PREP_BASE_MINUTES = 12;
export const PREP_PER_UNIT_MINUTES = 1.5;
export const PREP_MAX_MINUTES = 45;
export const PICKUP_BUFFER_MINUTES = 4;
export const TRAFFIC_FACTOR = 1.15;
export const MIN_TRANSIT_MINUTES = 6;
export const MAX_TRANSIT_MINUTES = 90;

/** Canonical delivery stages in progression order. */
export const TRACKING_STAGES = Object.freeze([
  { key: 'Placed', label: 'Order placed' },
  { key: 'Accepted', label: 'Restaurant confirmed' },
  { key: 'Preparing', label: 'Kitchen preparing' },
  { key: 'Ready for Pickup', label: 'Ready for pickup' },
  { key: 'Picked Up', label: 'Picked up by courier' },
  { key: 'Out for Delivery', label: 'Out for delivery' },
  { key: 'Delivered', label: 'Delivered' },
]);

const STAGE_INDEX = new Map(TRACKING_STAGES.map((stage, index) => [stage.key, index]));
const TERMINAL_STATUSES = new Set(['Delivered', 'Cancelled', 'Rejected']);

/**
 * @param {number} value
 * @returns {number}
 */
function round(value, places = 0) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/**
 * Validates a latitude/longitude pair.
 *
 * @param {number} latitude
 * @param {number} longitude
 * @returns {boolean}
 */
export function isValidCoordinate(latitude, longitude) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

/**
 * Normalises a coordinate-shaped object. Accepts both
 * `{ latitude, longitude }` and `{ lat, lng }` and nested `{ location }`.
 *
 * @param {object|null|undefined} input
 * @returns {{ latitude: number, longitude: number }|null}
 */
export function normalizeLocation(input) {
  if (!input || typeof input !== 'object') return null;

  const nested = input.location && typeof input.location === 'object' ? input.location : input;
  const latitude = Number(nested.latitude ?? nested.lat);
  const longitude = Number(nested.longitude ?? nested.lng ?? nested.lon);

  if (!isValidCoordinate(latitude, longitude)) return null;
  return { latitude, longitude };
}

/**
 * Great-circle distance between two coordinates in kilometres.
 *
 * @param {{ latitude: number, longitude: number }} a
 * @param {{ latitude: number, longitude: number }} b
 * @returns {number}
 */
export function haversineKm(a, b) {
  const earthRadiusKm = 6371;
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  const distance = 2 * earthRadiusKm * Math.asin(Math.sqrt(h));
  return round(Math.max(0, distance), 2);
}

/**
 * Estimates trip distance. Coordinates are authoritative; when they are not
 * available we fall back to pincode/city matching and label the basis so the
 * UI never pretends a heuristic is GPS data.
 *
 * @param {{ pickup?: object|null, drop?: object|null }} input
 * @returns {{ km: number, basis: 'coordinates'|'pincode'|'city'|'default' }}
 */
export function estimateDistanceKm({ pickup, drop } = {}) {
  const pickupLocation = normalizeLocation(pickup);
  const dropLocation = normalizeLocation(drop);

  if (pickupLocation && dropLocation) {
    return { km: haversineKm(pickupLocation, dropLocation), basis: 'coordinates' };
  }

  const pickupPincode = String(pickup?.pincode || '').trim();
  const dropPincode = String(drop?.pincode || '').trim();
  if (pickupPincode && pickupPincode === dropPincode) {
    return { km: 2.5, basis: 'pincode' };
  }

  const pickupCity = String(pickup?.city || '').trim().toLowerCase();
  const dropCity = String(drop?.city || '').trim().toLowerCase();
  if (pickupCity && pickupCity === dropCity) {
    return { km: 6, basis: 'city' };
  }

  return { km: 12, basis: 'default' };
}

/**
 * Prep time grows with the number of dishes and units, and can be overridden by
 * a restaurant-specific prep time when one is configured.
 *
 * @param {object} order
 * @param {object|null} [restaurant]
 * @returns {number} whole minutes
 */
export function estimatePrepMinutes(order, restaurant = null) {
  const items = Array.isArray(order?.items) ? order.items : [];
  const units = items.reduce((total, item) => total + Math.max(1, Number(item.quantity) || 1), 0);
  const configured = Number(restaurant?.prepTimeMinutes);
  const base = Number.isFinite(configured) && configured > 0 ? configured : PREP_BASE_MINUTES;
  const minutes = base + Math.max(0, units - 1) * PREP_PER_UNIT_MINUTES;
  return Math.round(Math.min(PREP_MAX_MINUTES, Math.max(base, minutes)));
}

/**
 * Transit time from distance and vehicle, including a pickup buffer and a
 * deterministic traffic allowance.
 *
 * @param {number} distanceKm
 * @param {string|null} [vehicleType]
 * @returns {number} whole minutes
 */
export function estimateTransitMinutes(distanceKm, vehicleType = null) {
  const speed = VEHICLE_SPEEDS_KMH[vehicleType] || DEFAULT_SPEED_KMH;
  const km = Math.max(0, Number(distanceKm) || 0);
  const raw = PICKUP_BUFFER_MINUTES + (km / speed) * 60 * TRAFFIC_FACTOR;
  return Math.round(Math.min(MAX_TRANSIT_MINUTES, Math.max(MIN_TRANSIT_MINUTES, raw)));
}

/**
 * Remaining minutes for the current status. Later stages consume more of the
 * original promise, so the ETA tightens as the order progresses.
 *
 * @param {string} status
 * @param {number} prepMinutes
 * @param {number} transitMinutes
 * @returns {number}
 */
export function remainingMinutesForStatus(status, prepMinutes, transitMinutes) {
  const prep = Math.max(0, Number(prepMinutes) || 0);
  const transit = Math.max(0, Number(transitMinutes) || 0);

  switch (status) {
    case 'Accepted':
      return Math.round(prep * 0.9 + transit);
    case 'Preparing':
      return Math.round(prep * 0.55 + transit);
    case 'Ready for Pickup':
      return Math.round(transit + 2);
    case 'Picked Up':
      return Math.round(transit * 0.8);
    case 'Out for Delivery':
      return Math.round(transit * 0.35);
    case 'Delivered':
    case 'Cancelled':
    case 'Rejected':
      return 0;
    case 'Placed':
    default:
      return Math.round(prep + transit);
  }
}

/**
 * Builds the customer-facing delivery estimate for an order.
 *
 * @param {object} input
 * @param {object} input.order
 * @param {object|null} [input.restaurant]
 * @param {object|null} [input.partner]
 * @param {Date|string} [input.now]
 * @returns {object}
 */
export function buildDeliveryEstimate({ order, restaurant = null, partner = null, now = new Date() }) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const safeNow = Number.isNaN(nowDate.getTime()) ? new Date() : nowDate;
  const status = String(order?.status || 'Placed');
  const terminal = TERMINAL_STATUSES.has(status);

  const distance = estimateDistanceKm({
    pickup: restaurant?.location || restaurant?.address || null,
    drop: order?.deliveryAddress || null,
  });
  const prepMinutes = estimatePrepMinutes(order, restaurant);
  const transitMinutes = estimateTransitMinutes(distance.km, partner?.vehicleType);
  const totalMinutes = prepMinutes + transitMinutes;

  const createdAt = order?.timestamps?.createdAt || order?.createdAt || safeNow.toISOString();
  const promisedAt =
    order?.deliveryPromise?.promisedAt ||
    new Date(new Date(createdAt).getTime() + totalMinutes * 60 * 1000).toISOString();

  const remainingMinutes = terminal
    ? 0
    : remainingMinutesForStatus(status, prepMinutes, transitMinutes);
  const etaAt = terminal
    ? status === 'Delivered'
      ? order?.timestamps?.updatedAt || order?.updatedAt || safeNow.toISOString()
      : null
    : new Date(safeNow.getTime() + remainingMinutes * 60 * 1000).toISOString();

  const promisedMs = new Date(promisedAt).getTime();
  const delayed = !terminal && Number.isFinite(promisedMs) && safeNow.getTime() > promisedMs;
  const delayMinutes = delayed
    ? Math.max(1, Math.ceil((safeNow.getTime() - promisedMs) / 60000))
    : 0;

  const confidence =
    distance.basis === 'coordinates'
      ? 'high'
      : distance.basis === 'pincode' || distance.basis === 'city'
        ? 'medium'
        : 'low';

  return {
    status,
    stageIndex: STAGE_INDEX.has(status) ? STAGE_INDEX.get(status) : 0,
    isTerminal: terminal,
    distanceKm: distance.km,
    distanceBasis: distance.basis,
    prepMinutes,
    transitMinutes,
    totalMinutes,
    remainingMinutes,
    promisedAt,
    etaAt,
    delayed,
    delayMinutes,
    confidence,
  };
}

/**
 * Builds a promise snapshot stored on a brand-new order so delay detection is
 * stable even if restaurant coordinates are added later.
 *
 * @param {object} order
 * @param {object|null} restaurant
 * @param {Date|string} [now]
 * @returns {object}
 */
export function buildDeliveryPromise(order, restaurant, now = new Date()) {
  const estimate = buildDeliveryEstimate({ order, restaurant, now });
  return {
    prepMinutes: estimate.prepMinutes,
    transitMinutes: estimate.transitMinutes,
    totalMinutes: estimate.totalMinutes,
    distanceKm: estimate.distanceKm,
    distanceBasis: estimate.distanceBasis,
    promisedAt: estimate.promisedAt,
    computedAt: (now instanceof Date ? now : new Date(now)).toISOString(),
  };
}

/**
 * Priority score for the courier's available-order pool. Ready food and older
 * orders rise to the top; proximity is added only when both endpoints have
 * coordinates.
 *
 * @param {object} order
 * @param {object|null} restaurant
 * @param {object|null} partner
 * @param {Date|string} [now]
 * @returns {{ score: number, pickupDistanceKm: number|null, pickupEtaMinutes: number|null, reasons: string[] }}
 */
export function scoreAvailableOrder(order, restaurant, partner, now = new Date()) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const reasons = [];

  let readiness = 10;
  if (order?.status === 'Ready for Pickup') {
    readiness = 30;
    reasons.push('ready now');
  } else if (order?.status === 'Preparing') {
    readiness = 20;
    reasons.push('preparing');
  }

  const createdAt = new Date(order?.timestamps?.createdAt || order?.createdAt || nowDate).getTime();
  const ageMinutes = Number.isFinite(createdAt)
    ? Math.max(0, (nowDate.getTime() - createdAt) / 60000)
    : 0;
  const ageScore = Math.min(20, ageMinutes / 2);
  if (ageMinutes >= 10) reasons.push('waiting a while');

  const partnerLocation = normalizeLocation(partner?.currentLocation) || normalizeLocation(partner);
  const pickupLocation = normalizeLocation(restaurant?.location);
  let pickupDistanceKm = null;
  let proximity = 0;

  if (partnerLocation && pickupLocation) {
    pickupDistanceKm = haversineKm(partnerLocation, pickupLocation);
    proximity = Math.max(0, 30 - pickupDistanceKm * 2);
    reasons.push(`${pickupDistanceKm.toFixed(1)} km to pickup`);
  }

  const pickupEtaMinutes =
    pickupDistanceKm === null
      ? null
      : Math.max(2, Math.round((pickupDistanceKm / DEFAULT_SPEED_KMH) * 60 * TRAFFIC_FACTOR));

  return {
    score: round(readiness + ageScore + proximity, 1),
    pickupDistanceKm,
    pickupEtaMinutes,
    reasons,
  };
}

/**
 * Ranks orders for a courier's pool (highest score first).
 *
 * @param {object|null} partner
 * @param {Array<object>} orders
 * @param {Map<string, object>|Record<string, object>} restaurantsById
 * @param {Date|string} [now]
 * @returns {Array<object>}
 */
export function rankAvailableOrders(partner, orders, restaurantsById, now = new Date()) {
  const lookup = restaurantsById instanceof Map
    ? restaurantsById
    : new Map(Object.entries(restaurantsById || {}));

  return (orders || [])
    .map((order) => {
      const restaurant = lookup.get(order.restaurantId) || null;
      const intelligence = scoreAvailableOrder(order, restaurant, partner, now);
      return {
        order,
        ...intelligence,
      };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aCreated = new Date(a.order?.timestamps?.createdAt || a.order?.createdAt || 0).getTime();
      const bCreated = new Date(b.order?.timestamps?.createdAt || b.order?.createdAt || 0).getTime();
      return aCreated - bCreated;
    })
    .map((entry, index) => ({
      ...entry.order,
      priorityScore: entry.score,
      priorityRank: index + 1,
      pickupDistanceKm: entry.pickupDistanceKm,
      pickupEtaMinutes: entry.pickupEtaMinutes,
      priorityReasons: entry.reasons,
    }));
}

/**
 * Scores a courier for an unassigned order. Used by the admin dispatch board.
 * Ineligible couriers are returned with `eligible: false` and a reason rather
 * than silently disappearing, so operators can see why nobody is available.
 *
 * @param {object} partner
 * @param {object|null} restaurant
 * @param {object} order
 * @param {Date|string} [now]
 * @returns {object}
 */
export function scorePartnerForOrder(partner, restaurant, order, now = new Date()) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const reasons = [];
  const activeOrderId = partner?.activeOrderId || null;

  if (!partner) {
    return { eligible: false, score: 0, reasons: ['partner not found'] };
  }
  if (!partner.isAvailable) reasons.push('offline');
  if (activeOrderId) reasons.push('busy with another order');
  const eligible = partner.isAvailable === true && !activeOrderId;

  const partnerLocation = normalizeLocation(partner?.currentLocation) || normalizeLocation(partner);
  const pickupLocation = normalizeLocation(restaurant?.location);
  let distanceKm = null;
  let proximity = 15;
  if (partnerLocation && pickupLocation) {
    distanceKm = haversineKm(partnerLocation, pickupLocation);
    proximity = Math.max(0, 40 - distanceKm * 2);
    reasons.push(`${distanceKm.toFixed(1)} km away`);
  } else {
    reasons.push('location not shared');
  }

  const totalDeliveries = Math.max(0, Number(partner.totalDeliveries) || 0);
  const experience = Math.min(20, totalDeliveries * 0.5);
  const rating = Number(partner.rating);
  const ratingScore = Number.isFinite(rating) && rating > 0 ? (Math.min(5, rating) / 5) * 25 : 12.5;

  const locationUpdatedAt = new Date(partner.locationUpdatedAt || 0).getTime();
  const locationAgeMinutes = Number.isFinite(locationUpdatedAt) && locationUpdatedAt > 0
    ? Math.max(0, (nowDate.getTime() - locationUpdatedAt) / 60000)
    : null;
  let freshness = 2;
  if (locationAgeMinutes !== null) {
    if (locationAgeMinutes <= 10) freshness = 15;
    else if (locationAgeMinutes <= 30) freshness = 10;
    else if (locationAgeMinutes <= 120) freshness = 5;
  }

  return {
    eligible,
    score: eligible ? round(proximity + experience + ratingScore + freshness, 1) : 0,
    distanceKm,
    etaMinutes: distanceKm === null ? null : estimateTransitMinutes(distanceKm, partner.vehicleType),
    components: {
      proximity: round(proximity, 1),
      experience: round(experience, 1),
      rating: round(ratingScore, 1),
      freshness,
    },
    reasons,
  };
}

/**
 * Builds the customer tracking timeline from recorded status history. Orders
 * created before status history existed still get a sane single-entry timeline.
 *
 * @param {object} order
 * @returns {Array<{ key: string, label: string, state: 'completed'|'current'|'upcoming', at: string|null }>}
 */
export function buildTrackingTimeline(order) {
  const status = String(order?.status || 'Placed');
  const terminalCancelled = status === 'Cancelled' || status === 'Rejected';
  const history = Array.isArray(order?.statusHistory) ? order.statusHistory : [];
  const reachedAt = new Map();

  for (const entry of history) {
    if (entry?.status && entry?.at && !reachedAt.has(entry.status)) {
      reachedAt.set(entry.status, entry.at);
    }
  }

  // Cancelled/rejected orders are not tracking stages themselves; highlight the
  // furthest stage that was actually reached instead of resetting to "Placed".
  let currentIndex = STAGE_INDEX.has(status) ? STAGE_INDEX.get(status) : 0;
  if (terminalCancelled) {
    currentIndex = 0;
    for (const key of reachedAt.keys()) {
      if (STAGE_INDEX.has(key)) currentIndex = Math.max(currentIndex, STAGE_INDEX.get(key));
    }
  }
  if (!reachedAt.has('Placed')) {
    const createdAt = order?.timestamps?.createdAt || order?.createdAt;
    if (createdAt) reachedAt.set('Placed', createdAt);
  }
  if (status === 'Delivered' && !reachedAt.has('Delivered')) {
    const updatedAt = order?.timestamps?.updatedAt || order?.updatedAt;
    if (updatedAt) reachedAt.set('Delivered', updatedAt);
  }

  return TRACKING_STAGES.map((stage, index) => {
    let state = 'upcoming';
    if (index < currentIndex) state = 'completed';
    else if (index === currentIndex) state = terminalCancelled ? 'completed' : 'current';
    if (status === 'Delivered' && index <= currentIndex) state = 'completed';

    return {
      key: stage.key,
      label: stage.label,
      state,
      at: reachedAt.get(stage.key) || null,
    };
  });
}

// End of intelligence.js

// Intelligence: Computes proximity estimates and dispatch priority metrics for active runs.
