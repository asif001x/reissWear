import mongoose from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { encodeAuditCursor } from '@shop/shared/schemas/audit';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { AuditLog } from '../auditLog.model.js';
import { resetAccessDeniedThrottle } from '../audit.service.js';
import { browser, createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';

useTestDatabase();
const app = createTestApp();

const BASE = '/api/v1/admin/audit-logs';
const UNKNOWN_ID = '0123456789abcdef01234567';
const oid = () => new mongoose.Types.ObjectId();

beforeEach(async () => {
  await seedSystemRoles();
  resetAccessDeniedThrottle();
});

const reader = (roleSlug = SYSTEM_ROLES.SUPER_ADMIN) => signedInAccount(app, { roleSlug });

/** Inserts entries directly (bypassing record()) so createdAt can be controlled. */
async function insert(count, build = () => ({})) {
  const start = Date.parse('2026-03-01T00:00:00.000Z');
  const docs = Array.from({ length: count }, (_, i) => ({
    actor: null,
    actorType: 'system',
    actorEmail: null,
    actorRole: null,
    action: 'role.created',
    outcome: 'success',
    targetType: null,
    targetId: null,
    metadata: { n: i },
    ipAddress: null,
    userAgent: null,
    requestId: null,
    createdAt: new Date(start + i * 60_000),
    ...build(i),
  }));
  await AuditLog.collection.insertMany(docs);
  return docs;
}

function expectError(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
}

/** Entries in the response that were not written by the access checks of this test. */
const seeded = (res) => res.body.data.filter((e) => e.action !== 'access.permission_denied');

describe('access control', () => {
  it('401 without a session', async () => {
    expectError(await browser(app).get(BASE), 401, 'UNAUTHENTICATED');
    expectError(await browser(app).get(`${BASE}/${UNKNOWN_ID}`), 401, 'UNAUTHENTICATED');
  });

  it('403 for customers and for staff without audit:read', async () => {
    const customer = await signedInAccount(app, { accountType: 'customer' });
    expectError(await customer.get(BASE), 403, 'FORBIDDEN');
    for (const slug of [
      SYSTEM_ROLES.SUPPORT,
      SYSTEM_ROLES.CATALOG_MANAGER,
      SYSTEM_ROLES.ORDER_MANAGER,
    ]) {
      const staff = await reader(slug);
      expectError(await staff.get(BASE), 403, 'FORBIDDEN');
      expectError(await staff.get(`${BASE}/${UNKNOWN_ID}`), 403, 'FORBIDDEN');
    }
  });

  it('200 for roles holding audit:read (admin, super admin)', async () => {
    for (const slug of [SYSTEM_ROLES.ADMIN, SYSTEM_ROLES.SUPER_ADMIN]) {
      const res = await (await reader(slug)).get(BASE);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });

  it('a suspended reader loses access immediately', async () => {
    const admin = await reader(SYSTEM_ROLES.ADMIN);
    await mongoose.connection
      .collection('users')
      .updateOne({ _id: admin.userId }, { $set: { status: 'suspended' } });
    expect((await admin.get(BASE)).status).toBe(401);
  });
});

describe('read-only API', () => {
  it('has no create, update or delete endpoint, and entries stay unchanged', async () => {
    const [doc] = await insert(1);
    const stored = await AuditLog.findOne().lean();
    const owner = await reader();
    const id = stored._id.toString();
    const attempts = [
      owner.post(BASE, { action: 'role.deleted', actorType: 'system' }),
      owner.patch(`${BASE}/${id}`, { action: 'role.deleted' }),
      owner.delete(`${BASE}/${id}`),
      owner.delete(BASE),
      owner.post(`${BASE}/${id}`, {}),
      owner.patch(BASE, {}),
    ];
    for (const res of await Promise.all(attempts)) expectError(res, 404, 'ROUTE_NOT_FOUND');
    const after = await AuditLog.find().lean();
    expect(after).toHaveLength(1);
    expect(after[0].action).toBe(doc.action);
    expect(after[0].metadata).toEqual(doc.metadata);
  });
});

describe('GET /admin/audit-logs', () => {
  it('newest first, with the public shape', async () => {
    const actorId = oid();
    const targetId = oid();
    await insert(2, (i) =>
      i === 1
        ? {
            actor: actorId,
            actorType: 'staff',
            actorEmail: 'boss@example.com',
            actorRole: 'super_admin',
            action: 'staff.suspended',
            targetType: 'staff',
            targetId,
            metadata: { before: { status: 'active' }, after: { status: 'suspended' } },
            ipAddress: '203.0.113.1',
            userAgent: 'UA',
            requestId: 'r-1',
          }
        : {},
    );
    const res = await (await reader()).get(BASE);
    expect(res.status).toBe(200);
    const [first, second] = seeded(res);
    expect(first).toEqual({
      id: expect.any(String),
      action: 'staff.suspended',
      outcome: 'success',
      actor: {
        id: actorId.toString(),
        type: 'staff',
        email: 'boss@example.com',
        role: 'super_admin',
      },
      target: { type: 'staff', id: targetId.toString() },
      metadata: { before: { status: 'active' }, after: { status: 'suspended' } },
      ipAddress: '203.0.113.1',
      userAgent: 'UA',
      requestId: 'r-1',
      createdAt: '2026-03-01T00:01:00.000Z',
    });
    expect(second).toMatchObject({
      action: 'role.created',
      actor: { id: null, type: 'system', email: null, role: null },
      target: null,
    });
    expect(res.body.meta).toEqual({ limit: 20, hasNextPage: false, nextCursor: null });
  });

  it('cursor pagination walks every entry exactly once, including same-millisecond ties', async () => {
    // 25 entries; entries 13–17 share one timestamp (ties are broken by id), and the first
    // page boundary falls inside that group (newest first: 24…18, then the tied five).
    await insert(25, (i) =>
      i >= 13 && i < 18 ? { createdAt: new Date('2026-03-01T00:15:00.000Z') } : {},
    );
    const owner = await reader();
    const seen = [];
    let cursor;
    let pages = 0;
    do {
      const res = await owner
        .get(BASE)
        .query({ limit: 10, action: 'role.created', ...(cursor && { cursor }) });
      expect(res.status).toBe(200);
      seen.push(...res.body.data.map((e) => e.metadata.n));
      cursor = res.body.meta.nextCursor;
      expect(res.body.meta.hasNextPage).toBe(Boolean(cursor));
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toHaveLength(25);
    expect(new Set(seen).size).toBe(25);
  });

  it('limit is capped at 100', async () => {
    await insert(120);
    const owner = await reader();
    const res = await owner.get(BASE).query({ limit: 100, action: 'role.created' });
    expect(res.body.data).toHaveLength(100);
    expect(res.body.meta.hasNextPage).toBe(true);
    expectError(await owner.get(BASE).query({ limit: 101 }), 400, 'VALIDATION_ERROR');
  });

  it('filters by actor, actor email, actor type, action, outcome, target and date range', async () => {
    const alice = oid();
    const role = oid();
    await insert(
      6,
      (i) =>
        [
          { actor: alice, actorType: 'staff', actorEmail: 'alice@example.com' },
          { action: 'staff.invited', targetType: 'staff', targetId: oid() },
          { action: 'role.deleted', targetType: 'role', targetId: role },
          { action: 'auth.admin_login_failed', outcome: 'failure', actorType: 'anonymous' },
          { action: 'staff.update_denied', outcome: 'denied', actor: alice, actorType: 'staff' },
          { createdAt: new Date('2026-06-01T00:00:00.000Z') },
        ][i],
    );
    const owner = await reader();
    const ids = async (query) => {
      const res = await owner.get(BASE).query(query);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return seeded(res).map((e) => e.metadata.n);
    };
    expect(await ids({ actor: alice.toString() })).toEqual([4, 0]);
    expect(await ids({ actorEmail: 'Alice@Example.com' })).toEqual([0]);
    expect(await ids({ actorType: 'anonymous' })).toEqual([3]);
    expect(await ids({ action: 'role.deleted' })).toEqual([2]);
    expect(await ids({ outcome: 'denied' })).toEqual([4]);
    expect(await ids({ outcome: 'failure' })).toEqual([3]);
    expect(await ids({ targetType: 'role' })).toEqual([2]);
    expect(await ids({ targetType: 'role', targetId: role.toString() })).toEqual([2]);
    expect(await ids({ targetType: 'staff', targetId: role.toString() })).toEqual([]);
    expect(await ids({ from: '2026-03-01T00:02:00.000Z', to: '2026-03-01T00:04:00.000Z' })).toEqual(
      [4, 3, 2],
    );
    expect(await ids({ from: '2026-05-01T00:00:00+02:00' })).toEqual([5]);
    expect(await ids({ actor: alice.toString(), outcome: 'success' })).toEqual([0]);
  });

  it('rejects invalid and unexpected query parameters', async () => {
    const owner = await reader();
    const bad = [
      { limit: 0 },
      { limit: 'ten' },
      { page: 2 }, // cursor pagination only
      { q: 'anything' }, // no free-text search
      { sort: 'actor' },
      { actor: 'not-an-id' },
      { actorEmail: 'nope' },
      { actorType: 'robot' },
      { action: 'role.exploded' },
      { outcome: 'maybe' },
      { targetType: 'planet' },
      { targetId: UNKNOWN_ID }, // needs targetType
      { from: 'yesterday' },
      { from: '2026-03-02T00:00:00Z', to: '2026-03-01T00:00:00Z' },
      { cursor: 'not a cursor!' },
      { cursor: Buffer.from('12:nothex').toString('base64url') },
      { cursor: 'x'.repeat(65) },
    ];
    for (const query of bad) {
      const res = await owner.get(BASE).query(query);
      expect(res.status, JSON.stringify(query)).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('operator injection in filters is rejected', async () => {
    await insert(2);
    const owner = await reader();
    for (const path of [
      `${BASE}?actor[$ne]=${UNKNOWN_ID}`,
      `${BASE}?action[$regex]=.*`,
      `${BASE}?targetType=role&targetId[$gt]=0`,
      `${BASE}?from[$gt]=0`,
    ]) {
      expectError(await owner.get(path), 400, 'VALIDATION_ERROR');
    }
  });

  it('a valid cursor past the last entry returns an empty page', async () => {
    await insert(3);
    const cursor = encodeAuditCursor({ createdAt: new Date('2020-01-01'), id: UNKNOWN_ID });
    const res = await (await reader()).get(BASE).query({ cursor, action: 'role.created' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta).toMatchObject({ hasNextPage: false, nextCursor: null });
  });
});

describe('GET /admin/audit-logs/:auditLogId', () => {
  it('returns one entry', async () => {
    await insert(1);
    const stored = await AuditLog.findOne().lean();
    const res = await (await reader(SYSTEM_ROLES.ADMIN)).get(`${BASE}/${stored._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.auditLog).toMatchObject({
      id: stored._id.toString(),
      action: 'role.created',
      metadata: { n: 0 },
    });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('404 for an unknown id, 400 for an invalid one', async () => {
    const owner = await reader();
    expectError(await owner.get(`${BASE}/${UNKNOWN_ID}`), 404, 'AUDIT_LOG_NOT_FOUND');
    expectError(await owner.get(`${BASE}/nope`), 400, 'VALIDATION_ERROR');
  });
});
