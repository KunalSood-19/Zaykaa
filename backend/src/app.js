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
import store from './utils/mongoStore.js';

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
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});

// Middleware: JSON and URL-encoded body parsing. The raw bytes are kept only
// for the payment webhook, whose signature is computed over the exact body.
app.use(
  express.json({
    verify: (req, _res, buf) => {
      if ((req.originalUrl || '').split('?')[0] === '/api/payments/webhook') {
        req.rawBody = Buffer.from(buf);
      }
    },
  })
);
app.use(express.urlencoded({ extended: true }));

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

// Health check endpoint
app.get('/api/health', async (req, res) => {
  try {
    await store.db.command({ ping: 1 }, { timeoutMS: 3000 });
  } catch {
    return res.status(503).json({ success: false, message: 'Database unavailable' });
  }
  res.status(200).json({
    success: true,
    message: 'Zaykaa API is running'
  });
});

// Feature routes
app.use('/api/auth', authRoutes);
app.use('/api/restaurants', restaurantRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/partners', deliveryRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/appeals', appealRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/payments', paymentRoutes);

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
