// Run the API against an in-memory MongoDB replica set for offline UI work.
// Usage: npm run dev:memory
import { startMemoryMongo } from './memory-mongo.js';

const memory = await startMemoryMongo({ dbName: process.env.MONGODB_DB_NAME || 'zaykaa_dev' });

const shutdown = async () => {
  await memory.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await import('../src/server.js');

// Script: Launches backend service backed by an ephemeral in-memory database instance.
