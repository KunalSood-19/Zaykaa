/**
 * @file server.js
 * @description HTTP server entrypoint with graceful shutdown and MongoDB initialization.
 */
import 'dotenv/config';
import app from './app.js';
import store from './utils/mongoStore.js';
import { startKeepAlive, resolveKeepAliveWindow } from './utils/keepAlive.js';
import defaultPaymentService from './modules/payments/payments.service.js';

const PORT = process.env.PORT || 3000;
const NODE_ENV = process.env.NODE_ENV || 'development';

/**
 * Keeps startup logs useful without leaking credentials: the URI user:pass
 * section is redacted if a driver error ever includes it.
 */
function describeMongoError(error) {
  const message = String(error?.message || error?.name || 'unknown error');
  return message.replace(/\/\/[^/\s@]+@/g, '//***:***@');
}

try {
  await store.connect();
} catch (error) {
  console.error('MongoDB startup check failed:', describeMongoError(error));
  await store.close();
  process.exit(1);
}
let keepAliveTimer = null;
let refundReconcileTimer = null;
const server = app.listen(PORT, () => {
  console.log(`Zaykaa server is running on http://localhost:${PORT} [${NODE_ENV}]`);
  keepAliveTimer = startKeepAlive({ window: resolveKeepAliveWindow() });

  // Webhooks are the primary refund path; this sweep catches missed ones. It
  // only runs when Razorpay credentials exist, and never blocks startup.
  if (defaultPaymentService.razorpayClient.isConfigured()) {
    const intervalMs =
      Number.parseInt(process.env.REFUND_RECONCILE_INTERVAL_MS ?? '', 10) || 15 * 60 * 1000;
    const sweep = () => {
      defaultPaymentService.reconcilePendingRefunds().catch((error) => {
        console.error('Refund reconciliation failed:', error?.message || error);
      });
    };
    refundReconcileTimer = setInterval(sweep, intervalMs);
    refundReconcileTimer.unref?.();
    console.log(`Refund reconciliation enabled every ${Math.round(intervalMs / 1000)}s`);
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n❌ Error: Port ${PORT} is already in use by another running process!`);
    console.error(`Please stop the previous server before starting a new one.\n`);
  } else {
    console.error('Server error:', err);
  }
  process.exit(1);
});

// Graceful shutdown handling
let shuttingDown = false;
const handleShutdown = (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nReceived ${signal}. Shutting down Zaykaa server gracefully...`);
  if (keepAliveTimer) clearInterval(keepAliveTimer);
  if (refundReconcileTimer) clearInterval(refundReconcileTimer);

  // Never let a hung keep-alive connection block a deploy forever.
  const forceExit = setTimeout(() => {
    console.error('Graceful shutdown timed out after 10s; forcing exit.');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close(async () => {
    clearTimeout(forceExit);
    await store.close();
    console.log('Zaykaa server closed.');
    process.exit(0);
  });

  // Drop idle keep-alive sockets immediately; in-flight requests may finish.
  server.closeIdleConnections?.();
};

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));

// Last-resort logging: an unhandled rejection or exception leaves the process in
// an unknown state, so report it and shut down cleanly instead of serving
// half-broken traffic.
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
  handleShutdown('unhandledRejection');
});
process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error);
  handleShutdown('uncaughtException');
});

export default server;

// Note: process listener handles graceful server shutdown on SIGTERM/SIGINT signals.
