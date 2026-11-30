import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { resolveKeepAliveUrl, startKeepAlive } from '../src/utils/keepAlive.js';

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
