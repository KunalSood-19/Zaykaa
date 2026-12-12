/**
 * @file keepAlive.js
 * @description Background ping utility to prevent idle sleep on free cloud hosting tiers.
 */
const DEFAULT_INTERVAL_MS = 10 * 60 * 1000;
const HEALTH_PATH = '/api/health';
const DEFAULT_WINDOW = { startHour: 7, endHour: 23, timeZone: 'Asia/Kolkata' };

/**
 * Reads an optional daytime keep-alive window from the environment.
 *
 * Render's free plan includes ~750 instance-hours per month. Pinging 24/7 uses
 * ~744 of them, so any deploy or restart can exhaust the quota and suspend the
 * service. The default window keeps the demo warm from 07:00 to 23:00 IST
 * (~496 hours/month) and lets it sleep overnight.
 *
 * Set KEEP_ALIVE_ALWAYS=true (or a paid plan) to ping around the clock.
 *
 * @param {Record<string, string|undefined>} [env]
 * @returns {{ startHour: number, endHour: number, timeZone: string }|null}
 */
export function resolveKeepAliveWindow(env = process.env) {
  if (String(env.KEEP_ALIVE_ALWAYS || '').toLowerCase() === 'true') return null;
  const startHour = Number.parseInt(env.KEEP_ALIVE_START_HOUR ?? '', 10);
  const endHour = Number.parseInt(env.KEEP_ALIVE_END_HOUR ?? '', 10);
  const timeZone = (env.KEEP_ALIVE_TIME_ZONE || DEFAULT_WINDOW.timeZone).trim();
  const start = Number.isInteger(startHour) && startHour >= 0 && startHour <= 23
    ? startHour
    : DEFAULT_WINDOW.startHour;
  const end = Number.isInteger(endHour) && endHour >= 0 && endHour <= 23
    ? endHour
    : DEFAULT_WINDOW.endHour;
  if (start === end) return null;
  return { startHour: start, endHour: end, timeZone: timeZone || DEFAULT_WINDOW.timeZone };
}

/**
 * @param {{ now?: Date, startHour?: number, endHour?: number, timeZone?: string }} [options]
 * @returns {boolean}
 */
export function isWithinKeepAliveWindow({
  now = new Date(),
  startHour = DEFAULT_WINDOW.startHour,
  endHour = DEFAULT_WINDOW.endHour,
  timeZone = DEFAULT_WINDOW.timeZone,
} = {}) {
  let hour;
  try {
    hour = Number.parseInt(
      new Intl.DateTimeFormat('en-US', {
        hour: '2-digit',
        hourCycle: 'h23',
        timeZone,
      }).format(now),
      10
    );
  } catch {
    hour = now.getUTCHours();
  }
  if (!Number.isInteger(hour)) return true;
  return startHour < endHour
    ? hour >= startHour && hour < endHour
    : hour >= startHour || hour < endHour;
}


/**
 * Resolves the URL a deployed instance should ping to stay warm.
 *
 * Render exports RENDER_EXTERNAL_URL automatically; KEEP_ALIVE_URL can point
 * anywhere else. Returns null when no public URL is configured.
 */
export function resolveKeepAliveUrl(env = process.env) {
  const raw = (env.KEEP_ALIVE_URL || env.RENDER_EXTERNAL_URL || '').trim();
  if (!raw) return null;

  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    url.pathname = HEALTH_PATH;
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Pings the health endpoint on an interval so a free host does not spin down.
 * Failures are ignored: the next tick retries.
 *
 * @param {{ url?: string|null, intervalMs?: number, fetchImpl?: Function, logger?: object }} [options]
 * @returns {NodeJS.Timeout|null}
 */
export function startKeepAlive({
  url = resolveKeepAliveUrl(),
  intervalMs = DEFAULT_INTERVAL_MS,
  fetchImpl = globalThis.fetch,
  logger = console,
  window: activeWindow = null,
  now = () => new Date(),
} = {}) {
  if (!url || typeof fetchImpl !== 'function' || intervalMs <= 0) return null;

  const ping = () => {
    if (activeWindow) {
      try {
        if (!isWithinKeepAliveWindow({ now: now(), ...activeWindow })) return;
      } catch {
        // A bad timezone must not stop the service from running.
      }
    }
    try {
      const pending = fetchImpl(url, {
        method: 'GET',
        signal: AbortSignal.timeout(10000),
      });
      pending?.catch?.(() => {});
    } catch {
      // Retry on the next interval.
    }
  };

  const windowLabel = activeWindow
    ? ` (${activeWindow.startHour}:00–${activeWindow.endHour}:00 ${activeWindow.timeZone})`
    : '';
  logger.log?.(
    `Keep-alive pings enabled every ${Math.round(intervalMs / 1000)}s${windowLabel} -> ${url}`
  );
  const timer = setInterval(ping, intervalMs);
  timer.unref?.();
  return timer;
}

// Health: Periodic ping mechanism to maintain backend instance readiness and prevent sleep.
