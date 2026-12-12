/**
 * @file requestLogger.js
 * @description Structured, single-line JSON request logging for API traffic.
 *
 * Logs only `/api/*` so static assets do not drown the Render log stream. Each
 * response carries an `X-Request-Id` header (reusing an inbound one when a
 * trusted proxy supplied it) so a browser error can be matched to a log line.
 */
import { randomUUID } from 'node:crypto';

/**
 * @param {{ logger?: { log?: Function }, now?: () => number, enabled?: boolean }} [options]
 * @returns {Function} Express middleware
 */
export function createRequestLogger({
  logger = console,
  now = Date.now,
  enabled = process.env.NODE_ENV !== 'test',
} = {}) {
  return function requestLogger(req, res, next) {
    if (!enabled || !req.path.startsWith('/api/')) return next();

    const inbound = String(req.get('x-request-id') || '').trim();
    const requestId = inbound && inbound.length <= 100 ? inbound : randomUUID();
    req.requestId = requestId;
    res.set('X-Request-Id', requestId);

    const startedAt = now();
    let logged = false;

    const write = () => {
      if (logged) return;
      logged = true;
      const payload = {
        level: 'info',
        time: new Date().toISOString(),
        requestId,
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs: Math.max(0, now() - startedAt),
        ip: req.ip || null,
        userId: req.user?.id || null,
      };
      try {
        logger.log?.(JSON.stringify(payload));
      } catch {
        // Logging must never break a request.
      }
    };

    res.on('finish', write);
    res.on('close', write);
    next();
  };
}

export default createRequestLogger;

// End of requestLogger.js
