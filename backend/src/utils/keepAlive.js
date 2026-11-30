/**
 * @file keepAlive.js
 * @description Background ping utility to prevent idle sleep on free cloud hosting tiers.
 */
const DEFAULT_INTERVAL_MS = 10 * 60 * 1000;
const HEALTH_PATH = '/api/health';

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
} = {}) {
  if (!url || typeof fetchImpl !== 'function' || intervalMs <= 0) return null;

  const ping = () => {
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

  logger.log?.(`Keep-alive pings enabled every ${Math.round(intervalMs / 1000)}s -> ${url}`);
  const timer = setInterval(ping, intervalMs);
  timer.unref?.();
  return timer;
}

// Health: Periodic ping mechanism to maintain backend instance readiness and prevent sleep.
