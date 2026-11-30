/**
 * @file server.js
 * @description HTTP server entrypoint with graceful shutdown and MongoDB initialization.
 */
import 'dotenv/config';
import app from './app.js';
import store from './utils/mongoStore.js';
import { startKeepAlive } from './utils/keepAlive.js';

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
const server = app.listen(PORT, () => {
  console.log(`Zaykaa server is running on http://localhost:${PORT} [${NODE_ENV}]`);
  keepAliveTimer = startKeepAlive();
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
const handleShutdown = (signal) => {
  console.log(`\nReceived ${signal}. Shutting down Zaykaa server gracefully...`);
  if (keepAliveTimer) clearInterval(keepAliveTimer);
  server.close(async () => {
    await store.close();
    console.log('Zaykaa server closed.');
    process.exit(0);
  });
};

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));

export default server;

// Note: process listener handles graceful server shutdown on SIGTERM/SIGINT signals.
