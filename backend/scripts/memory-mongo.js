import { MongoMemoryReplSet } from 'mongodb-memory-server';

/**
 * Starts a single-node MongoDB replica set in a temporary directory.
 *
 * Production and normal development use the configured Atlas cluster. This
 * helper exists so integration tests and offline UI verification can exercise
 * the same transactional store without an external database.
 */
export async function startMemoryMongo({ dbName = 'zaykaa_test' } = {}) {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });

  process.env.MONGODB_URI = replSet.getUri();
  process.env.MONGODB_DB_NAME = dbName;

  return {
    uri: process.env.MONGODB_URI,
    dbName,
    stop: () => replSet.stop(),
  };
}
