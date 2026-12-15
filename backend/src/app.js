/**
 * @file app.js
 * @description Express application setup, security headers, and router composition.
 */

import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

import authRoutes from './modules/auth/auth.routes.js';
import restaurantRoutes from './modules/restaurants/restaurant.routes.js';
import customerRoutes from './modules/customers/customer.routes.js';
import orderRoutes from './modules/orders/order.routes.js';
import deliveryRoutes from './modules/delivery/delivery.routes.js';
import reviewRoutes from './modules/reviews/review.routes.js';
import complaintRoutes from './modules/complaints/complaint.routes.js';
import appealRoutes from './modules/suspensions/appeal.routes.js';
import adminRoutes from './modules/admin/admin.routes.js';
import supportRoutes from './modules/support/support.routes.js';
import paymentRoutes from './modules/payments/payments.routes.js';
import walletRoutes from './modules/wallet/wallet.routes.js';
import rescueRoutes from './modules/rescue/rescue.routes.js';
import store from './utils/mongoStore.js';
import { buildHealthReport } from './utils/health.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import { createSecurityHeaders } from './middleware/securityHeaders.js';
import {
  globalApiLimiter,
  orderWriteLimiter,
  paymentLimiter,
  supportLimiter,
} from './middleware/rateLimit.middleware.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDistDir = path.resolve(__dirname, '../../frontend/dist');
const portalEntryPoints = {
  customer: 'customer.html',
  restaurant: 'restaurant.html',
  delivery: 'delivery.html',
  admin: 'admin.html'
};

const app = express();
app.disable('x-powered-by');

// Render terminates TLS and forwards the real client address. Trust exactly one
// proxy hop so `req.ip` (and therefore the rate limiter) sees the browser, not
// the shared egress proxy. Override with TRUST_PROXY_HOPS when self-hosting.
const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS ?? '1', 10);
app.set('trust proxy', Number.isFinite(trustProxyHops) ? trustProxyHops : 1);

app.use(createRequestLogger());
// Security headers go before the limiter so a 429 response carries them too.
app.use(createSecurityHeaders());
app.use('/api', globalApiLimiter);

// Middleware: JSON and URL-encoded body parsing. The raw bytes are kept only
// for the payment webhook, whose signature is computed over the exact body.
app.use(
  express.json({
    // No route accepts large payloads: images are URLs, not uploads. Keeping the
    // cap small means a malicious body cannot exhaust the 512 MB free instance.
    limit: '256kb',
    verify: (req, _res, buf) => {
      if ((req.originalUrl || '').split('?')[0] === '/api/payments/webhook') {
        req.rawBody = Buffer.from(buf);
      }
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '64kb' }));

// Public marketing homepage and brand pages (React landing app)
app.get(['/', '/about', '/support', '/privacy', '/terms'], (req, res, next) => {
  res.sendFile(path.join(frontendDistDir, 'index.html'), err => {
    if (err) next(err);
  });
});

// Serve the React build (three independently styled portal entry points).
// Seed and user-entered media still use /assets/images/... from the pre-Vite
// layout, while Vite copies public assets to /images. Keep both working so
// existing restaurant banners are not broken by the build change.
app.use('/assets/images', express.static(path.join(frontendDistDir, 'images')));
app.use('/assets/icons', express.static(path.join(frontendDistDir, 'icons')));
app.use(express.static(frontendDistDir, { index: false }));

// Client-side routes inside a portal return that portal's HTML shell.
app.get(/^\/(customer|restaurant|delivery|admin)(\/.*)?$/, (req, res, next) => {
  const portal = req.path.split('/')[1];
  res.sendFile(path.join(frontendDistDir, portalEntryPoints[portal]), err => {
    if (err) next(err);
  });
});

// Health check endpoint. Reports database reachability plus the deployed build
// so a stale release can be spotted from a single curl.
app.get('/api/health', async (req, res) => {
  let dbOk = true;
  try {
    await store.db.command({ ping: 1 }, { timeoutMS: 3000 });
  } catch {
    dbOk = false;
  }
  const report = buildHealthReport({
    dbOk,
    uptimeSeconds: process.uptime(),
  });
  return res.status(dbOk ? 200 : 503).json(report);
});

// Feature routes. Tight per-surface limits sit in front of the expensive ones.
app.use('/api/auth', authRoutes);
app.use('/api/restaurants', restaurantRoutes);
app.use('/api/customers', customerRoutes);
app.post('/api/orders', orderWriteLimiter);
app.use('/api/orders', orderRoutes);
app.use('/api/partners', deliveryRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/appeals', appealRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/support', supportLimiter);
app.use('/api/support', supportRoutes);
app.post('/api/payments/orders/:orderId/intent', paymentLimiter);
app.post('/api/payments/orders/:orderId/verify', paymentLimiter);
app.post('/api/payments/orders/:orderId/refund', paymentLimiter);
app.use('/api/payments', paymentRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/rescue', rescueRoutes);

// API 404 handler: matches any unhandled /api route
app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `API endpoint '${req.originalUrl}' not found`
    }
  });
});

// Centralized error handling middleware
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const statusCode = err.statusCode || err.status || 500;
  const isDevelopment = process.env.NODE_ENV === 'development';

  let errorCode = err.code;
  if (!errorCode) {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      errorCode = 'INVALID_JSON_BODY';
    } else if (statusCode === 400) {
      errorCode = 'BAD_REQUEST';
    } else if (statusCode === 404) {
      errorCode = 'NOT_FOUND';
    } else {
      errorCode = 'INTERNAL_SERVER_ERROR';
    }
  }

  res.status(statusCode).json({
    success: false,
    error: {
      code: errorCode,
      message: statusCode >= 500 ? 'An unexpected server error occurred' : err.message,
      ...(err.details ? { details: err.details } : {}),
      ...(isDevelopment && statusCode < 500 && err.stack ? { stack: err.stack } : {})
    }
  });
});

export default app;

// Note: portalEntryPoints defines static HTML fallbacks for multi-tenant portal views.
