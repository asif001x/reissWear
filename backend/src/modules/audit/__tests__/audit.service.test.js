import mongoose from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_AUDIT_ACTIONS, AUDIT_ACTIONS } from '@shop/shared/constants/audit';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { logger } from '../../../config/logger.js';
import { ApiError } from '../../../lib/ApiError.js';
import { inTransaction } from '../../../lib/transaction.js';
import { AuditLog } from '../auditLog.model.js';
import {
  record,
  recordAccessDenied,
  recordDenial,
  recordSafely,
  resetAccessDeniedThrottle,
  sanitizeMetadata,
} from '../audit.service.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';

useTestDatabase();

const staffActor = {
  id: new mongoose.Types.ObjectId().toString(),
  accountType: 'staff',
  email: 'boss@example.com',
  role: 'super_admin',
  // Extra principal fields are ignored, never stored.
  sessionId: new mongoose.Types.ObjectId().toString(),
  permissions: ['staff:manage'],
};
const targetId = new mongoose.Types.ObjectId();

afterEach(() => vi.restoreAllMocks());

describe('AuditLog model', () => {
  it('requires a known action and a valid actor type, outcome and target type', async () => {
    const base = { action: AUDIT_ACTIONS.ROLE_CREATED, actorType: 'staff' };
    await expect(AuditLog.create({ ...base, action: 'role.exploded' })).rejects.toThrow(
      /Unknown audit action/,
    );
    await expect(AuditLog.create({ ...base, actorType: 'robot' })).rejects.toThrow();
    await expect(AuditLog.create({ ...base, outcome: 'maybe' })).rejects.toThrow();
    await expect(AuditLog.create({ ...base, targetType: 'planet' })).rejects.toThrow();
    await expect(AuditLog.create({ action: AUDIT_ACTIONS.ROLE_CREATED })).rejects.toThrow(
      /actorType/,
    );
    await expect(AuditLog.create({ ...base, metadata: ['list'] })).rejects.toThrow(/metadata/);
    await expect(
      AuditLog.create({ ...base, metadata: { blob: 'x'.repeat(9000) } }),
    ).rejects.toThrow(/metadata/);
    const ok = await AuditLog.create(base);
    expect(ok.outcome).toBe('success');
    expect(ok.createdAt).toBeInstanceOf(Date);
    expect(ok.toObject()).not.toHaveProperty('updatedAt');
  });

  it('has the indexes the list endpoint and the retention policy rely on', async () => {
    const indexes = await AuditLog.collection.indexes();
    const keys = indexes.map((i) => JSON.stringify(i.key));
    expect(keys).toEqual(
      expect.arrayContaining([
        JSON.stringify({ createdAt: -1, _id: -1 }),
        JSON.stringify({ actor: 1, createdAt: -1, _id: -1 }),
        JSON.stringify({ action: 1, createdAt: -1, _id: -1 }),
        JSON.stringify({ targetType: 1, targetId: 1, createdAt: -1, _id: -1 }),
      ]),
    );
    const ttl = indexes.find((i) => i.expireAfterSeconds !== undefined);
    expect(ttl.key).toEqual({ createdAt: 1 });
    expect(ttl.expireAfterSeconds).toBe(365 * 24 * 3600);
  });

  it('is append-only: updates and deletes through the model are refused', async () => {
    const entry = await record({ action: AUDIT_ACTIONS.ROLE_CREATED, actor: staffActor });
    const filter = { _id: entry._id };
    const change = { $set: { action: AUDIT_ACTIONS.ROLE_DELETED } };
    const attempts = [
      () => AuditLog.updateOne(filter, change),
      () => AuditLog.updateMany(filter, change),
      () => AuditLog.findOneAndUpdate(filter, change),
      () => AuditLog.findByIdAndUpdate(entry._id, change),
      () => AuditLog.replaceOne(filter, { action: AUDIT_ACTIONS.ROLE_DELETED, actorType: 'staff' }),
      () => AuditLog.deleteOne(filter),
      () => AuditLog.deleteMany({}),
      () => AuditLog.findOneAndDelete(filter),
      () => AuditLog.findByIdAndDelete(entry._id),
      () =>
        AuditLog.bulkWrite([{ deleteOne: { filter } }, { updateOne: { filter, update: change } }]),
      async () => {
        const doc = await AuditLog.findById(entry._id);
        doc.action = AUDIT_ACTIONS.ROLE_DELETED;
        await doc.save();
      },
      async () => (await AuditLog.findById(entry._id)).deleteOne(),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toThrow(/append-only/);
    }
    const stored = await AuditLog.findById(entry._id).lean();
    expect(stored.action).toBe(AUDIT_ACTIONS.ROLE_CREATED);
  });
});

describe('record()', () => {
  it('stores the actor snapshot, target, outcome, metadata and request context', async () => {
    const entry = await record({
      action: AUDIT_ACTIONS.STAFF_ROLE_CHANGED,
      actor: staffActor,
      targetType: 'staff',
      targetId,
      metadata: { before: { role: 'support' }, after: { role: 'admin' } },
      context: { ip: '203.0.113.9', userAgent: 'Vitest/1.0', requestId: 'req-1' },
    });
    const stored = await AuditLog.findById(entry._id).lean();
    expect(stored).toMatchObject({
      action: 'staff.role_changed',
      outcome: 'success',
      actorType: 'staff',
      actorEmail: 'boss@example.com',
      actorRole: 'super_admin',
      targetType: 'staff',
      metadata: { before: { role: 'support' }, after: { role: 'admin' } },
      ipAddress: '203.0.113.9',
      userAgent: 'Vitest/1.0',
      requestId: 'req-1',
    });
    expect(stored.actor.toString()).toBe(staffActor.id);
    expect(stored.targetId.equals(targetId)).toBe(true);
    expect(stored).not.toHaveProperty('sessionId');
    expect(stored).not.toHaveProperty('permissions');
  });

  it('defaults to the system actor and supports anonymous events; customers get no role', async () => {
    const system = await record({ action: AUDIT_ACTIONS.STAFF_SEEDED });
    expect(system).toMatchObject({ actor: null, actorType: 'system', actorEmail: null });
    const anonymous = await record({
      action: AUDIT_ACTIONS.AUTH_ADMIN_LOGIN_FAILED,
      actorType: 'anonymous',
      outcome: 'failure',
      targetType: 'staff',
      targetId,
    });
    expect(anonymous).toMatchObject({ actorType: 'anonymous', outcome: 'failure' });
    const customer = await record({
      action: AUDIT_ACTIONS.ACCESS_ADMIN_DENIED,
      actor: {
        id: targetId.toString(),
        accountType: 'customer',
        email: 'c@example.com',
        role: 'x',
      },
    });
    expect(customer).toMatchObject({ actorType: 'customer', actorRole: null });
  });

  it('rejects invalid entries (programming errors) and writes nothing', async () => {
    const invalid = [
      { action: 'staff.teleported' },
      { action: AUDIT_ACTIONS.ROLE_CREATED, targetType: 'role' }, // target id missing
      { action: AUDIT_ACTIONS.ROLE_CREATED, targetId }, // target type missing
      { action: AUDIT_ACTIONS.ROLE_CREATED, targetType: 'role', targetId: 'not-an-id' },
      { action: AUDIT_ACTIONS.ROLE_CREATED, actor: staffActor, actorType: 'system' },
      { action: AUDIT_ACTIONS.ROLE_CREATED, actor: { id: 'nope', accountType: 'staff' } },
      { action: AUDIT_ACTIONS.ROLE_CREATED, actorType: 'staff' }, // only system/anonymous
      { action: AUDIT_ACTIONS.ROLE_CREATED, outcome: 'meh' },
      { action: AUDIT_ACTIONS.ROLE_CREATED, metadata: 'text' },
      { action: AUDIT_ACTIONS.ROLE_CREATED, extra: true },
    ];
    for (const entry of invalid) {
      await expect(record(entry)).rejects.toThrow(/Invalid audit entry/);
    }
    expect(await AuditLog.countDocuments()).toBe(0);
  });

  it('is part of the caller transaction: rolled back together with the change', async () => {
    await expect(
      inTransaction(async (session) => {
        await record({ action: AUDIT_ACTIONS.ROLE_CREATED, actor: staffActor }, { session });
        throw new Error('the change failed');
      }),
    ).rejects.toThrow('the change failed');
    expect(await AuditLog.countDocuments()).toBe(0);
  });

  it('every catalogued action can be recorded', async () => {
    for (const action of ALL_AUDIT_ACTIONS) await record({ action });
    expect(await AuditLog.countDocuments()).toBe(ALL_AUDIT_ACTIONS.length);
  });
});

describe('sanitizeMetadata()', () => {
  it('redacts sensitive keys at any depth and token-shaped values', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlLXZhbHVl';
    const linkToken = 'Ab3dEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE';
    expect(linkToken).toHaveLength(43);
    const clean = sanitizeMetadata({
      password: 'hunter2',
      newPassword: 'x',
      passwordHash: '$argon2id$...',
      token: 'abc',
      refreshToken: 'abc',
      tokenHash: 'abc',
      cookie: 'at=1',
      Authorization: 'Bearer x',
      apiKey: 'k',
      clientSecret: 's',
      nested: { deeper: { inviteToken: 'abc', ok: 'kept' } },
      list: [{ secret: 1 }, jwt],
      someValue: jwt,
      link: linkToken,
      slug: 'a_very_long_role_slug_that_is_43_chars_long', // lowercase: not a token
      sessionId: '0123456789abcdef01234567',
    });
    expect(clean).toEqual({
      password: '[REDACTED]',
      newPassword: '[REDACTED]',
      passwordHash: '[REDACTED]',
      token: '[REDACTED]',
      refreshToken: '[REDACTED]',
      tokenHash: '[REDACTED]',
      cookie: '[REDACTED]',
      Authorization: '[REDACTED]',
      apiKey: '[REDACTED]',
      clientSecret: '[REDACTED]',
      nested: { deeper: { inviteToken: '[REDACTED]', ok: 'kept' } },
      list: [{ secret: '[REDACTED]' }, '[REDACTED]'],
      someValue: '[REDACTED]',
      link: '[REDACTED]',
      slug: 'a_very_long_role_slug_that_is_43_chars_long',
      sessionId: '0123456789abcdef01234567',
    });
  });

  it('bounds size and depth and drops unsafe keys and values', () => {
    const id = new mongoose.Types.ObjectId();
    const date = new Date('2026-01-02T03:04:05.000Z');
    const clean = sanitizeMetadata({
      id,
      date,
      long: 'x'.repeat(1000),
      many: Array.from({ length: 200 }, (_, i) => i),
      deep: { a: { b: { c: { d: { e: 1 } } } } },
      $where: 'sleep(1000)',
      'a.b': 1,
      fn: () => 1,
      instance: new Map([['k', 'v']]),
      nan: Number.NaN,
      nothing: undefined,
    });
    expect(clean.id).toBe(id.toString());
    expect(clean.date).toBe('2026-01-02T03:04:05.000Z');
    expect(clean.long).toHaveLength(301);
    expect(clean.many).toHaveLength(50);
    expect(clean.deep).toEqual({ a: { b: { c: '[TRUNCATED]' } } });
    expect(clean).not.toHaveProperty('$where');
    expect(clean).not.toHaveProperty('a.b');
    expect(clean).not.toHaveProperty('fn');
    expect(clean).not.toHaveProperty('instance');
    expect(clean.nan).toBeNull();
    expect(clean.nothing).toBeNull();
  });

  it('is applied by record(): secrets never reach the database', async () => {
    const entry = await record({
      action: AUDIT_ACTIONS.AUTH_PASSWORD_CHANGED,
      actor: staffActor,
      metadata: { password: 'correct horse', note: 'ok' },
    });
    const raw = await AuditLog.collection.findOne({ _id: entry._id });
    expect(raw.metadata).toEqual({ password: '[REDACTED]', note: 'ok' });
    expect(JSON.stringify(raw)).not.toContain('correct horse');
  });
});

describe('failure handling', () => {
  it('recordSafely logs a failed write (without metadata) instead of throwing', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {});
    vi.spyOn(AuditLog, 'create').mockRejectedValueOnce(new Error('disk full'));
    const result = await recordSafely({
      action: AUDIT_ACTIONS.AUTH_LOGOUT,
      metadata: { email: 'private@example.com' },
    });
    expect(result).toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
    const [fields] = error.mock.calls[0];
    expect(fields).toMatchObject({ event: 'audit.write_failed', action: 'auth.logout' });
    expect(JSON.stringify(fields)).not.toContain('private@example.com');
  });

  it('record() surfaces a failed write to the caller', async () => {
    vi.spyOn(AuditLog, 'create').mockRejectedValueOnce(new Error('disk full'));
    await expect(record({ action: AUDIT_ACTIONS.ROLE_CREATED })).rejects.toThrow('disk full');
  });
});

describe('recordDenial()', () => {
  it('records guard refusals with the code and missing permissions, ignores other errors', async () => {
    const entry = { action: AUDIT_ACTIONS.ROLE_CREATE_DENIED, actor: staffActor, metadata: {} };
    await recordDenial(
      new ApiError(403, ERROR_CODES.ESCALATION_FORBIDDEN, 'no', [
        { path: 'body.permissions', message: 'order:refund' },
      ]),
      entry,
    );
    await recordDenial(ApiError.conflict(ERROR_CODES.LAST_SUPER_ADMIN, 'no'), entry);
    await recordDenial(ApiError.notFound(ERROR_CODES.ROLE_NOT_FOUND), entry);
    await recordDenial(ApiError.badRequest(), entry);
    await recordDenial(new Error('boom'), entry);
    const logs = await AuditLog.find().sort({ createdAt: 1, _id: 1 }).lean();
    expect(logs.map((l) => [l.outcome, l.metadata])).toEqual([
      ['denied', { code: 'ESCALATION_FORBIDDEN', missingPermissions: ['order:refund'] }],
      ['denied', { code: 'LAST_SUPER_ADMIN' }],
    ]);
  });
});

describe('recordAccessDenied()', () => {
  it('records once per key and window', async () => {
    resetAccessDeniedThrottle();
    const entry = { action: AUDIT_ACTIONS.ACCESS_PERMISSION_DENIED, actor: staffActor };
    await recordAccessDenied('k1', entry);
    await recordAccessDenied('k1', entry);
    await recordAccessDenied('k2', entry);
    expect(await AuditLog.countDocuments()).toBe(2);
    resetAccessDeniedThrottle();
    await recordAccessDenied('k1', entry);
    expect(await AuditLog.countDocuments()).toBe(3);
  });
});
