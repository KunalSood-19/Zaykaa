import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { createRateLimiter } from '../src/middleware/rateLimit.middleware.js';
import { createRequestLogger } from '../src/middleware/requestLogger.js';
import { createSecurityHeaders } from '../src/middleware/securityHeaders.js';
import { buildHealthReport } from '../src/utils/health.js';

function fakeResponse() {
  const headers = {};
  const listeners = new Map();
  return {
    statusCode: 200,
    body: null,
    headers,
    set(name, value) {
      headers[name.toLowerCase()] = value;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    on(event, handler) {
      listeners.set(event, handler);
      return this;
    },
    emit(event) {
      listeners.get(event)?.();
    },
  };
}

describe('1. Fixed-window rate limiter', () => {
  test('allows requests up to the limit then answers 429 with Retry-After', () => {
    let clock = 1_000;
    const limiter = createRateLimiter({ max: 2, windowMs: 60_000, now: () => clock });

    const first = fakeResponse();
    let calls = 0;
    limiter({ ip: '10.0.0.1' }, first, () => { calls += 1; });
    const second = fakeResponse();
    limiter({ ip: '10.0.0.1' }, second, () => { calls += 1; });

    assert.equal(calls, 2);
    assert.equal(second.headers['ratelimit-remaining'], '0');

    const third = fakeResponse();
    limiter({ ip: '10.0.0.1' }, third, () => { calls += 1; });

    assert.equal(calls, 2);
    assert.equal(third.statusCode, 429);
    assert.equal(third.body.error.code, 'RATE_LIMITED');
    assert.equal(third.headers['retry-after'], '60');

    clock += 60_001;
    const afterWindow = fakeResponse();
    limiter({ ip: '10.0.0.1' }, afterWindow, () => { calls += 1; });
    assert.equal(calls, 3);
  });

  test('tracks each client and each signed-in user separately', () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 60_000, now: () => 5_000 });

    let allowed = 0;
    limiter({ ip: '10.0.0.2' }, fakeResponse(), () => { allowed += 1; });
    limiter({ ip: '10.0.0.3' }, fakeResponse(), () => { allowed += 1; });
    assert.equal(allowed, 2);

    const sameIp = fakeResponse();
    limiter({ ip: '10.0.0.2' }, sameIp, () => { allowed += 1; });
    assert.equal(sameIp.statusCode, 429);

    // An attached account takes precedence over the IP, so one user cannot
    // dodge the limit by switching networks and two users behind the same NAT
    // do not share a bucket.
    const perUser = createRateLimiter({ max: 1, windowMs: 60_000, now: () => 5_000 });
    let userCalls = 0;

    perUser({ ip: '10.0.0.4', user: { id: 'usr_1' } }, fakeResponse(), () => { userCalls += 1; });
    const sameUserNewIp = fakeResponse();
    perUser({ ip: '10.0.0.5', user: { id: 'usr_1' } }, sameUserNewIp, () => { userCalls += 1; });
    assert.equal(sameUserNewIp.statusCode, 429);
    assert.equal(userCalls, 1);

    const otherUserSameIp = fakeResponse();
    perUser({ ip: '10.0.0.4', user: { id: 'usr_2' } }, otherUserSameIp, () => { userCalls += 1; });
    assert.equal(otherUserSameIp.statusCode, 200);
    assert.equal(userCalls, 2);
  });

  test('reset() clears all buckets', () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 60_000, now: () => 1 });
    limiter({ ip: 'a' }, fakeResponse(), () => {});
    assert.equal(limiter.size(), 1);
    limiter.reset();
    assert.equal(limiter.size(), 0);
  });
});

describe('2. Structured request logging', () => {
  test('logs one JSON line per API response and echoes a request id', () => {
    const lines = [];
    const logger = { log: (line) => lines.push(line) };
    const middleware = createRequestLogger({ logger, now: () => 1_000, enabled: true });

    const req = {
      path: '/api/orders',
      originalUrl: '/api/orders?limit=5',
      method: 'POST',
      ip: '203.0.113.9',
      user: { id: 'usr_1' },
      get: () => undefined,
    };
    const res = fakeResponse();

    middleware(req, res, () => {});
    assert.match(req.requestId, /[0-9a-f-]{36}/);
    assert.equal(res.headers['x-request-id'], req.requestId);

    res.statusCode = 201;
    res.emit('finish');
    res.emit('close'); // must not log twice

    assert.equal(lines.length, 1);
    const entry = JSON.parse(lines[0]);
    assert.equal(entry.method, 'POST');
    assert.equal(entry.path, '/api/orders?limit=5');
    assert.equal(entry.status, 201);
    assert.equal(entry.userId, 'usr_1');
    assert.equal(entry.requestId, req.requestId);
  });

  test('ignores non-API assets and reuses an inbound request id', () => {
    const lines = [];
    const middleware = createRequestLogger({
      logger: { log: (line) => lines.push(line) },
      enabled: true,
    });

    const assetReq = { path: '/customer', originalUrl: '/customer', method: 'GET', get: () => undefined };
    const assetRes = fakeResponse();
    middleware(assetReq, assetRes, () => {});
    assert.equal(assetRes.headers['x-request-id'], undefined);

    const req = {
      path: '/api/health',
      originalUrl: '/api/health',
      method: 'GET',
      get: (name) => (name === 'x-request-id' ? 'trace-abc' : undefined),
    };
    const res = fakeResponse();
    middleware(req, res, () => {});
    assert.equal(req.requestId, 'trace-abc');
    assert.equal(res.headers['x-request-id'], 'trace-abc');
  });
});

describe('3. Health report', () => {
  test('describes a healthy deployment with build metadata', () => {
    const report = buildHealthReport({
      dbOk: true,
      environment: 'production',
      version: '2.1.0',
      commit: 'abc123',
      uptimeSeconds: 42.6,
      now: Date.UTC(2026, 0, 1),
    });

    assert.equal(report.success, true);
    assert.equal(report.status, 'ok');
    assert.equal(report.database, 'connected');
    assert.equal(report.message, 'Zaykaa API is running');
    assert.equal(report.version, '2.1.0');
    assert.equal(report.commit, 'abc123');
    assert.equal(report.uptimeSeconds, 43);
    assert.equal(report.timestamp, '2026-01-01T00:00:00.000Z');
  });

  test('reports a degraded service when the database is down', () => {
    const report = buildHealthReport({ dbOk: false, uptimeSeconds: 0 });
    assert.equal(report.success, false);
    assert.equal(report.status, 'degraded');
    assert.equal(report.database, 'unavailable');
    assert.equal(report.message, 'Database unavailable');
  });
});

describe('4. Security headers', () => {
  test('sends baseline headers, keeps geolocation and denies camera/microphone', () => {
    const middleware = createSecurityHeaders({ production: false });
    const res = fakeResponse();
    let called = false;
    middleware({ path: '/api/orders' }, res, () => {
      called = true;
    });

    assert.equal(called, true);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN');
    assert.match(res.headers['permissions-policy'], /geolocation=\(self\)/);
    assert.match(res.headers['permissions-policy'], /camera=\(\)/);
    assert.match(res.headers['permissions-policy'], /microphone=\(\)/);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers['strict-transport-security'], undefined);
  });

  test('adds HSTS only in production and never caches static assets as API', () => {
    const res = fakeResponse();
    createSecurityHeaders({ production: true })({ path: '/' }, res, () => {});
    assert.match(res.headers['strict-transport-security'], /max-age=31536000/);
    assert.equal(res.headers['cache-control'], undefined);
  });
});

// Test Suite: Confirms security header presence and rate limiter enforcement.
