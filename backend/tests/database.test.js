import { Writable } from 'node:stream';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger } from '../src/config/logger.js';
import {
  checkTopology,
  connectDatabase,
  disconnectDatabase,
  getDatabaseState,
  isDatabaseConnected,
} from '../src/config/database.js';
import { createApp } from '../src/app.js';
import { TEST_REPL_SET_OPTIONS } from './helpers/testDb.js';

// Real mongod (in-memory, single-node replica set) — not a mock.
let replSet;
let uri;
const messages = [];
const logger = createLogger({
  level: 'debug',
  destination: new Writable({
    write(chunk, encoding, callback) {
      messages.push(JSON.parse(chunk.toString()).msg);
      callback();
    },
  }),
});
const app = createApp({ logger });

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create(TEST_REPL_SET_OPTIONS);
  uri = replSet.getUri('shop_test');
});

afterAll(async () => {
  await disconnectDatabase();
  await replSet?.stop();
});

describe('database connection', () => {
  it('reports failure without throwing when MongoDB is unreachable', async () => {
    const ok = await connectDatabase({
      uri: 'mongodb://127.0.0.1:1/shop_test',
      retry: false,
      serverSelectionTimeoutMS: 300,
      logger,
    });
    expect(ok).toBe(false);
    expect(isDatabaseConnected()).toBe(false);
    expect(messages).toContain('MongoDB connection failed');
    await request(app).get('/ready').expect(503);
  });

  it('connects, logs the event, and flips /ready to 200', async () => {
    const ok = await connectDatabase({ uri, retry: false, logger });
    expect(ok).toBe(true);
    expect(getDatabaseState()).toBe('connected');
    expect(messages).toContain('MongoDB connected');

    const res = await request(app).get('/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { status: 'ready', database: 'connected' } });
  });

  it('detects a replica set and can run a transaction', async () => {
    expect(await checkTopology()).toEqual({ replicaSet: 'testset', supportsTransactions: true });

    const collection = mongoose.connection.db.collection('phase0_tx_check');
    const session = await mongoose.startSession();
    await session.withTransaction(async () => {
      await collection.insertOne({ ok: true }, { session });
    });
    await session.endSession();
    expect(await collection.countDocuments()).toBe(1);
  });

  it('applies sanitizeFilter so injected operators are never executed', async () => {
    const Probe = mongoose.model('Phase0Probe', new mongoose.Schema({ name: String }));
    await Probe.create({ name: 'secret' });
    // { $ne: null } would match every document; sanitizeFilter turns it into a literal
    // value, which then fails casting instead of running as an operator.
    await expect(Probe.find({ name: { $ne: null } })).rejects.toBeInstanceOf(
      mongoose.Error.CastError,
    );
    expect(await Probe.find({ name: 'secret' })).toHaveLength(1);
    mongoose.deleteModel('Phase0Probe');
  });

  it('logs disconnects and reports /ready 503 afterwards', async () => {
    await disconnectDatabase();
    expect(getDatabaseState()).toBe('disconnected');
    expect(messages).toContain('MongoDB disconnected');
    const res = await request(app).get('/ready');
    expect(res.status).toBe(503);
    expect(res.body.error.details).toEqual({ database: 'disconnected' });
  });
});
