import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectInAppBrowser,
  isInsecurePaymentContext,
  getPaymentBrowserWarning,
} from '../../frontend/src/lib/paymentBrowser.js';

describe('Payment browser guard', () => {
  test('detects the in-app browsers Razorpay cannot render in', () => {
    assert.equal(
      detectInAppBrowser('Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 [FBAN/FBIOS;FBAV/1.0]'),
      'the Facebook app'
    );
    assert.equal(
      detectInAppBrowser('Mozilla/5.0 (iPhone) Instagram 123.0.0.0'),
      'the Instagram app'
    );
    assert.equal(
      detectInAppBrowser('Mozilla/5.0 (Linux; Android 13; SM-G991B Build/TP1A; wv)'),
      'an in-app WebView'
    );
    assert.equal(
      detectInAppBrowser('Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/120 Safari/537.36'),
      null
    );
  });

  test('flags insecure non-loopback contexts only', () => {
    assert.equal(
      isInsecurePaymentContext({ isSecureContext: false, hostname: 'zaykaa-8rbb.onrender.com' }),
      true
    );
    assert.equal(
      isInsecurePaymentContext({ isSecureContext: false, hostname: 'localhost' }),
      false
    );
    assert.equal(
      isInsecurePaymentContext({ isSecureContext: true, hostname: 'zaykaa-8rbb.onrender.com' }),
      false
    );
  });

  test('returns an actionable warning and stays quiet for normal browsers', () => {
    const inApp = getPaymentBrowserWarning({
      isSecureContext: true,
      location: { hostname: 'zaykaa-8rbb.onrender.com' },
      navigator: { userAgent: 'Mozilla/5.0 Instagram 300' },
    });
    assert.match(inApp, /Open in browser/);
    assert.match(inApp, /saved/);

    const insecure = getPaymentBrowserWarning({
      isSecureContext: false,
      location: { hostname: '192.168.1.20' },
      navigator: { userAgent: 'Mozilla/5.0 Chrome/120' },
    });
    assert.match(insecure, /HTTPS/);

    assert.equal(
      getPaymentBrowserWarning({
        isSecureContext: true,
        location: { hostname: 'zaykaa-8rbb.onrender.com' },
        navigator: { userAgent: 'Mozilla/5.0 Chrome/120 Safari/537.36' },
      }),
      null
    );
  });
});

// Test Suite: Verifies in-app browser and insecure origin detection before payment launch.
