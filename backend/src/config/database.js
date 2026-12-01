import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

const RETRY_INITIAL_MS = 1000;
const RETRY_MAX_MS = 30_000;
const READY_STATES = ['disconnected', 'connected', 'connecting', 'disconnecting'];

mongoose.set('strictQuery', true);
mongoose.set('sanitizeFilter', true);

let log = logger;
let retryTimer = null;
let stopping = false;
let listenersAttached = false;
// Until the first successful connection, failures are reported once per attempt by connectDatabase.
let hasConnected = false;

export const getDatabaseState = () => READY_STATES[mongoose.connection.readyState] ?? 'unknown';
export const isDatabaseConnected = () => mongoose.connection.readyState === 1;

function attachConnectionListeners() {
  if (listenersAttached) return;
  listenersAttached = true;
  const conn = mongoose.connection;
  // Only the database name and host are logged — never the URI (it can contain credentials).
  conn.on('connected', () => {
    hasConnected = true;
    log.info({ db: conn.name, host: conn.host }, 'MongoDB connected');
  });
  conn.on('reconnected', () => log.info({ db: conn.name }, 'MongoDB reconnected'));
  conn.on('disconnected', () => {
    if (stopping) log.info('MongoDB disconnected');
    else if (hasConnected)
      log.warn('MongoDB disconnected; the driver will keep trying to reconnect');
  });
  conn.on('error', (err) => {
    if (hasConnected) log.error({ err }, 'MongoDB connection error');
  });
}

/** Transactions (order placement, stock) need a replica set or sharded cluster (ADR-006). */
export async function checkTopology() {
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  const supportsTransactions = Boolean(hello.setName) || hello.msg === 'isdbgrid';
  if (!supportsTransactions) {
    log.warn('MongoDB is not a replica set: transactions will fail. See docs/ARCHITECTURE.md §4.6');
  }
  return { replicaSet: hello.setName ?? null, supportsTransactions };
}

/**
 * Connects to MongoDB. On failure it retries in the background with exponential
 * backoff (unless `retry` is false), so the HTTP server stays up and /ready reports 503.
 * @returns {Promise<boolean>} whether the first attempt connected
 */
export async function connectDatabase({
  uri = env.MONGODB_URI,
  retry = true,
  serverSelectionTimeoutMS = 5000,
  logger: customLogger,
} = {}) {
  if (customLogger) log = customLogger;
  stopping = false;
  attachConnectionListeners();

  const attempt = async (n) => {
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS });
      await checkTopology();
      return true;
    } catch (err) {
      log.error(
        { err: { name: err.name, message: err.message }, attempt: n },
        'MongoDB connection failed',
      );
      if (!retry || stopping) return false;
      const delay = Math.min(RETRY_INITIAL_MS * 2 ** (n - 1), RETRY_MAX_MS);
      log.info({ retryInMs: delay }, 'Retrying MongoDB connection');
      retryTimer = setTimeout(() => attempt(n + 1), delay);
      retryTimer.unref();
      return false;
    }
  };

  return attempt(1);
}

export async function disconnectDatabase() {
  stopping = true;
  clearTimeout(retryTimer);
  await mongoose.disconnect();
}
