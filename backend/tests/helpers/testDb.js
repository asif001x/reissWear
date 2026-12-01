import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { connectDatabase, disconnectDatabase } from '../../src/config/database.js';
import { createLogger } from '../../src/config/logger.js';

/**
 * Options for every in-memory replica set in the tests. Each test file starts its own mongod;
 * with many starting at once (parallel files, small CI runners) the default 10 s start-up limit
 * was sometimes too short ("failed to start within 10000ms"). Test-only: the app's database
 * connection settings are unchanged. Stays below the 180 s hookTimeout (vitest.config.js).
 */
export const TEST_REPL_SET_OPTIONS = Object.freeze({
  replSet: { count: 1 },
  instanceOpts: [{ launchTimeout: 60_000 }],
});

/**
 * Real in-memory MongoDB replica set per test file (transactions work, ADR-012).
 * Collections are emptied before each test; indexes (unique email, token hashes) are built.
 */
export function useTestDatabase() {
  let replSet;
  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create(TEST_REPL_SET_OPTIONS);
    await connectDatabase({
      uri: replSet.getUri('shop_test'),
      retry: false,
      logger: createLogger({ level: 'silent' }),
    });
    await mongoose.connection.syncIndexes();
  });
  beforeEach(async () => {
    await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
  });
  afterAll(async () => {
    await disconnectDatabase();
    await replSet?.stop();
  });
}
