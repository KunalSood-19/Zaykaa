/**
 * @file rateLimit.middleware.js
 * @description Small fixed-window rate limiter for the single-process deployment.
 *
 * Render runs exactly one free instance, so an in-process counter is enough and
 * avoids another dependency. Every limiter keeps its own bucket map, prunes
 * expired entries lazily, and answers 429 with a `Retry-After` header so
 * clients know when to try again.
 */

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX = 60;
// Hard ceiling on tracked keys so a flood of unique IPs cannot grow the map
// without bound. When reached, the oldest buckets are dropped first.
const MAX_TRACKED_KEYS = 5_000;

/**
 * @typedef {object} RateLimiterOptions
 * @property {number} [windowMs]  Length of the fixed window in milliseconds.
 * @property {number} [max]       Requests allowed per key per window.
 * @property {string} [message]   Human-readable 429 message.
 * @property {string} [code]      Machine-readable 429 error code.
 * @property {(req: object) => string} [keyGenerator]
 * @property {() => number} [now] Injectable clock, used by tests.
 */

/**
 * Builds an Express middleware plus a `reset()` helper.
 *
 * @param {RateLimiterOptions} [options]
 * @returns {Function & { reset: () => void }}
 */
export function createRateLimiter({
  windowMs = DEFAULT_WINDOW_MS,
  max = DEFAULT_MAX,
  message = 'Too many requests. Please slow down and try again shortly.',
  code = 'RATE_LIMITED',
  keyGenerator = defaultKeyGenerator,
  now = Date.now,
} = {}) {
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new TypeError('windowMs must be a positive number');
  }
  if (!Number.isInteger(max) || max <= 0) {
    throw new TypeError('max must be a positive integer');
  }

  /** @type {Map<string, { count: number, resetAt: number }>} */
  const buckets = new Map();

  function prune(currentTime) {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= currentTime) buckets.delete(key);
    }
    // Still too many live keys: drop the entries closest to expiry.
    while (buckets.size > MAX_TRACKED_KEYS) {
      const oldestKey = buckets.keys().next().value;
      buckets.delete(oldestKey);
    }
  }

  const limiter = function rateLimit(req, res, next) {
    const currentTime = now();
    const key = String(keyGenerator(req) || 'unknown');
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= currentTime) {
      if (buckets.size >= MAX_TRACKED_KEYS) prune(currentTime);
      bucket = { count: 0, resetAt: currentTime + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, max - bucket.count);
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - currentTime) / 1000));

    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(remaining));
    res.set('RateLimit-Reset', String(resetSeconds));

    if (bucket.count > max) {
      res.set('Retry-After', String(resetSeconds));
      return res.status(429).json({
        success: false,
        error: { code, message },
      });
    }

    return next();
  };

  limiter.reset = () => buckets.clear();
  limiter.size = () => buckets.size;

  return limiter;
}

/**
 * Prefers the authenticated account and falls back to the client IP. Render
 * forwards the real address through `X-Forwarded-For`, which Express exposes as
 * `req.ip` once `trust proxy` is enabled in app.js.
 *
 * @param {object} req
 * @returns {string}
 */
function defaultKeyGenerator(req) {
  return req.user?.id || req.ip || req.socket?.remoteAddress || 'unknown';
}

/** Shared limiter for all API traffic; individual routes add tighter limits. */
export const globalApiLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 600,
  message: 'Too many requests from this client. Try again in a minute.',
});

/** Credential endpoints: registration, login and password reset. */
export const authLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  message: 'Too many sign-in attempts. Try again in a minute.',
});

/** Order placement is expensive (pricing, stock, notifications). */
export const orderWriteLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  message: 'Too many order attempts. Try again in a minute.',
  code: 'RATE_LIMITED',
});

/** Payment intent, verification and refund calls. */
export const paymentLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  message: 'Too many payment requests. Try again in a minute.',
});

/** Support assistant traffic, including message sends. */
export const supportLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  message: 'Too many support requests. Try again in a minute.',
});

export default createRateLimiter;

// End of rateLimit.middleware.js

// Middleware: Enforces sliding-window request throttling to protect sensitive endpoints.
