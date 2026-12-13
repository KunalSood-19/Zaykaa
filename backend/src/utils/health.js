/**
 * @file health.js
 * @description Builds the `/api/health` payload without touching Express.
 *
 * Kept pure so the shape can be unit tested and reused by uptime monitors.
 */

/**
 * @param {{
 *   dbOk: boolean,
 *   environment?: string,
 *   version?: string,
 *   commit?: string|null,
 *   uptimeSeconds?: number,
 *   now?: number,
 * }} input
 * @returns {object}
 */
export function buildHealthReport({
  dbOk,
  environment = process.env.NODE_ENV || 'development',
  version = process.env.npm_package_version || '1.0.0',
  commit = process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || null,
  uptimeSeconds = 0,
  now = Date.now(),
} = {}) {
  return {
    success: Boolean(dbOk),
    status: dbOk ? 'ok' : 'degraded',
    message: dbOk ? 'Zaykaa API is running' : 'Database unavailable',
    database: dbOk ? 'connected' : 'unavailable',
    environment,
    version,
    commit,
    uptimeSeconds: Math.max(0, Math.round(Number(uptimeSeconds) || 0)),
    timestamp: new Date(now).toISOString(),
  };
}

export default buildHealthReport;

// End of health.js

// Health: Reports runtime readiness and backing store connectivity status.
