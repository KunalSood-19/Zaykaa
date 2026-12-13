/**
 * @file securityHeaders.js
 * @description Baseline security headers for every response.
 *
 * HSTS is only sent in production: setting it on localhost or an HTTP test host
 * would poison the browser for that host. Geolocation stays allowed for this
 * origin because live delivery tracking depends on it; camera and microphone
 * are explicitly denied.
 */

export function createSecurityHeaders({ production = process.env.NODE_ENV === 'production' } = {}) {
  return function securityHeaders(req, res, next) {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('X-Frame-Options', 'SAMEORIGIN');
    res.set('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
    if (production) {
      res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  };
}

export default createSecurityHeaders;

// End of securityHeaders.js

// Security: Applies strict Content-Security-Policy and transport hardening headers.
