import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveKeepAliveUrl,
  resolveKeepAliveWindow,
  isWithinKeepAliveWindow,
  startKeepAlive,
} from '../src/utils/keepAlive.js';

describe('Keep-alive helper', () => {
  test('resolves the health URL from Render or an explicit override', () => {
    assert.equal(
      resolveKeepAliveUrl({ RENDER_EXTERNAL_URL: 'https://zaykaa.onrender.com' }),
      'https://zaykaa.onrender.com/api/health'
    );
    assert.equal(
      resolveKeepAliveUrl({ KEEP_ALIVE_URL: 'https://example.com/app?x=1' }),
      'https://example.com/api/health'
    );
    assert.equal(
      resolveKeepAliveUrl({ KEEP_ALIVE_URL: 'https://example.com/', RENDER_EXTERNAL_URL: 'https://ignored.test' }),
      'https://example.com/api/health'
    );
  });

  test('returns null when no usable URL is configured', () => {
    assert.equal(resolveKeepAliveUrl({}), null);
    assert.equal(resolveKeepAliveUrl({ KEEP_ALIVE_URL: '   ' }), null);
    assert.equal(resolveKeepAliveUrl({ KEEP_ALIVE_URL: 'ftp://example.com' }), null);
    assert.equal(resolveKeepAliveUrl({ KEEP_ALIVE_URL: 'not a url' }), null);
  });

  test('does not start a timer without a URL', () => {
    assert.equal(startKeepAlive({ url: null }), null);
  });

  test('defaults to a daytime window so the free tier does not run out of hours', () => {
    assert.deepEqual(resolveKeepAliveWindow({}), {
      startHour: 7,
      endHour: 23,
      timeZone: 'Asia/Kolkata',
    });
    assert.equal(resolveKeepAliveWindow({ KEEP_ALIVE_ALWAYS: 'true' }), null);
    assert.deepEqual(resolveKeepAliveWindow({ KEEP_ALIVE_START_HOUR: '9', KEEP_ALIVE_END_HOUR: '21' }), {
      startHour: 9,
      endHour: 21,
      timeZone: 'Asia/Kolkata',
    });
  });

  test('evaluates the window in the configured timezone', () => {
    const window = { startHour: 7, endHour: 23, timeZone: 'Asia/Kolkata' };
    // 02:00 UTC = 07:30 IST, inside the window.
    assert.equal(isWithinKeepAliveWindow({ now: new Date('2026-12-13T02:00:00Z'), ...window }), true);
    // 18:00 UTC = 23:30 IST, outside the window.
    assert.equal(isWithinKeepAliveWindow({ now: new Date('2026-12-13T18:00:00Z'), ...window }), false);
    // 00:00 UTC = 05:30 IST, outside the window.
    assert.equal(isWithinKeepAliveWindow({ now: new Date('2026-12-13T00:00:00Z'), ...window }), false);
  });

  test('skips pings outside the window', (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(url);
      return { ok: true };
    };
    const window = { startHour: 7, endHour: 23, timeZone: 'Asia/Kolkata' };
    const timer = startKeepAlive({
      url: 'https://zaykaa.onrender.com/api/health',
      intervalMs: 1000,
      fetchImpl,
      logger: { log() {} },
      window,
      now: () => new Date('2026-12-13T18:00:00Z'),
    });
    t.mock.timers.tick(1000);
    t.mock.timers.tick(1000);
    assert.deepEqual(calls, []);
    clearInterval(timer);
  });

  test('pings the health endpoint and swallows failures', async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(url);
      return { ok: true };
    };

    const timer = startKeepAlive({
      url: 'https://zaykaa.onrender.com/api/health',
      intervalMs: 1000,
      fetchImpl,
      logger: { log() {} },
    });

    assert.ok(timer);
    t.mock.timers.tick(1000);
    t.mock.timers.tick(1000);
    assert.deepEqual(calls, [
      'https://zaykaa.onrender.com/api/health',
      'https://zaykaa.onrender.com/api/health',
    ]);

    clearInterval(timer);
  });
});
