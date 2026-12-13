/**
 * @file paymentBrowser.js
 * @description Tells the checkout whether the current browser can host
 * Razorpay Checkout at all.
 *
 * Razorpay refuses to render inside many in-app browsers (Instagram,
 * Facebook, Messenger, LINE, WeChat, Snapchat, Opera Mini, UC Browser and
 * generic Android WebViews) and it requires a secure context for non-local
 * hosts. Catching that before the payment sheet opens turns a confusing
 * failure into an actionable message and still lets the order be saved for
 * payment from a normal browser later.
 */

const IN_APP_BROWSERS = [
  [/FBAN|FBAV|FB_IAB|FBIOS/i, 'the Facebook app'],
  [/Instagram/i, 'the Instagram app'],
  [/Messenger/i, 'the Messenger app'],
  [/\bLine\//i, 'the LINE app'],
  [/MicroMessenger/i, 'WeChat'],
  [/Snapchat/i, 'the Snapchat app'],
  [/Opera Mini/i, 'Opera Mini'],
  [/UCBrowser|UC Browser/i, 'UC Browser'],
  [/; wv\)/i, 'an in-app WebView'],
];

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * @param {string} [userAgent]
 * @returns {string|null} human name of the hosting app, or null
 */
export function detectInAppBrowser(userAgent = '') {
  const ua = String(userAgent || '');
  if (!ua) return null;
  for (const [pattern, label] of IN_APP_BROWSERS) {
    if (pattern.test(ua)) return label;
  }
  return null;
}

/**
 * @param {{ isSecureContext?: boolean, hostname?: string }} [context]
 * @returns {boolean}
 */
export function isInsecurePaymentContext({ isSecureContext, hostname = '' } = {}) {
  if (isSecureContext !== false) return false;
  const host = String(hostname || '').toLowerCase();
  return !LOOPBACK_HOSTS.has(host);
}

/**
 * @param {Window|{ isSecureContext?: boolean, location?: { hostname?: string }, navigator?: { userAgent?: string } }|null} [win]
 * @returns {string|null} warning shown in checkout, or null when payments can run
 */
export function getPaymentBrowserWarning(win = typeof window === 'undefined' ? null : window) {
  if (!win) return null;

  if (
    isInsecurePaymentContext({
      isSecureContext: win.isSecureContext,
      hostname: win.location?.hostname,
    })
  ) {
    return 'Payments need a secure HTTPS connection. Open this site over HTTPS in Chrome or Safari, then complete the payment.';
  }

  const inApp = detectInAppBrowser(win.navigator?.userAgent || '');
  if (inApp) {
    return `Razorpay cannot open inside ${inApp}. Tap the browser menu (⋮ or Share) and choose “Open in browser”, then retry the payment. Your order will be saved so you can pay later.`;
  }

  return null;
}

export default getPaymentBrowserWarning;

// Preflight: Detects restricted in-app webviews and insecure origins before checkout.
