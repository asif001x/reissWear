import { beforeEach, describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AUTH_TOKEN_TYPES, AuthToken } from '../../auth/authToken.model.js';
import { Session } from '../../auth/session.model.js';
import { Role } from '../../roles/role.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { User } from '../../users/user.model.js';
import { removeStaff, updateStaff } from '../staff.service.js';
import { browser, createTestApp, PASSWORD } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { useTestMailer } from '../../../../tests/helpers/testMailer.js';
import { accountWithPassword, signedInAccount } from '../../../../tests/helpers/staff.js';

useTestDatabase();
const mail = useTestMailer();
const app = createTestApp();

const BASE = '/api/v1/admin/staff';
const UNKNOWN_ID = '0123456789abcdef01234567';

let roles;
beforeEach(async () => {
  await seedSystemRoles();
  roles = Object.fromEntries((await Role.find()).map((r) => [r.slug, r]));
});

const staff = (roleSlug, options) => signedInAccount(app, { roleSlug, ...options });
const superAdmin = () => staff(SYSTEM_ROLES.SUPER_ADMIN);

/** A custom role holding staff:manage plus `permissions`: a "staff manager" who is not super. */
async function staffManager(permissions = []) {
  const role = await Role.create({
    name: 'Staff Manager',
    slug: 'staff_manager',
    permissions: [...new Set([P.STAFF_MANAGE, ...permissions])],
  });
  return signedInAccount(app, { roleId: role._id });
}

const isLive = async (account) => (await account.get('/api/v1/auth/me')).status === 200;

function expectError(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
}

async function inviteVia(actor, overrides = {}) {
  return actor.post(BASE, {
    name: 'New Staff',
    email: 'new.staff@example.com',
    roleId: roles.support.id,
    ...overrides,
  });
}

describe('access control', () => {
  const routes = [
    ['get', BASE],
    ['post', BASE],
    ['get', `${BASE}/${UNKNOWN_ID}`],
    ['patch', `${BASE}/${UNKNOWN_ID}`],
    ['delete', `${BASE}/${UNKNOWN_ID}`],
    ['post', `${BASE}/${UNKNOWN_ID}/resend-invite`],
  ];

  it('401 without a session', async () => {
    for (const [method, path] of routes) {
      const res = await browser(app)[method](path);
      expectError(res, 401, 'UNAUTHENTICATED');
    }
  });

  it('403 for customers and for staff without staff:manage (including admin)', async () => {
    const accounts = [
      await signedInAccount(app, { accountType: 'customer' }),
      await staff(SYSTEM_ROLES.ADMIN),
      await staff(SYSTEM_ROLES.SUPPORT),
      await staff(SYSTEM_ROLES.CATALOG_MANAGER),
    ];
    for (const account of accounts) {
      for (const [method, path] of routes) {
        expectError(await account[method](path), 403, 'FORBIDDEN');
      }
    }
  });

  it('suspended staff are signed out (401), even with staff:manage', async () => {
    const owner = await staff(SYSTEM_ROLES.SUPER_ADMIN, { status: 'suspended' });
    expectError(await owner.get(BASE), 401, 'INVALID_TOKEN');
  });
});

describe('GET /admin/staff', () => {
  it('lists staff newest first, with pagination, and never customers or removed staff', async () => {
    const owner = await superAdmin();
    await staff(SYSTEM_ROLES.SUPPORT);
    await staff(SYSTEM_ROLES.ADMIN, { status: 'suspended' });
    await signedInAccount(app, { accountType: 'customer' });
    await accountWithPassword({ email: 'gone@example.com', roleSlug: 'admin', status: 'deleted' });

    const res = await owner.get(`${BASE}?limit=2`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta).toMatchObject({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: true,
    });
    const page2 = await owner.get(`${BASE}?limit=2&page=2`);
    expect(page2.body.data).toHaveLength(1);
    const all = [...res.body.data, ...page2.body.data];
    expect(all.every((s) => s.role && s.status !== 'deleted')).toBe(true);
    expect(all.map((s) => s.email)).not.toContain('gone@example.com');
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|failedLogin|lockUntil/);
  });

  it('filters by status, role and search text', async () => {
    const owner = await superAdmin();
    await staff(SYSTEM_ROLES.SUPPORT);
    await staff(SYSTEM_ROLES.ADMIN, { status: 'suspended' });
    expect((await inviteVia(owner)).status).toBe(201);

    const suspended = await owner.get(`${BASE}?status=suspended`);
    expect(suspended.body.data.map((s) => s.role.slug)).toEqual(['admin']);
    const support = await owner.get(`${BASE}?roleId=${roles.support.id}`);
    expect(support.body.data).toHaveLength(2); // the active one + the invitation
    const invited = await owner.get(`${BASE}?status=invited`);
    expect(invited.body.data).toHaveLength(1);
    expect(invited.body.data[0].invitation).toMatchObject({ expired: false });
    expect(new Date(invited.body.data[0].invitation.expiresAt) > new Date()).toBe(true);
    const search = await owner.get(`${BASE}?q=NEW.STAFF`);
    expect(search.body.data.map((s) => s.email)).toEqual(['new.staff@example.com']);
    // Regex characters are matched literally.
    expect((await owner.get(`${BASE}?q=.*`)).body.data).toHaveLength(0);
  });

  it('rejects unknown filters and limits over 100', async () => {
    const owner = await superAdmin();
    expectError(await owner.get(`${BASE}?limit=101`), 400, 'VALIDATION_ERROR');
    expectError(await owner.get(`${BASE}?sort=email`), 400, 'VALIDATION_ERROR');
    expectError(await owner.get(`${BASE}?status=deleted`), 400, 'VALIDATION_ERROR');
    expectError(await owner.get(`${BASE}?roleId=nope`), 400, 'VALIDATION_ERROR');
  });
});

describe('GET /admin/staff/:staffId', () => {
  it('returns one staff member; customers and removed staff are not found', async () => {
    const owner = await superAdmin();
    const member = await staff(SYSTEM_ROLES.SUPPORT);
    const res = await owner.get(`${BASE}/${member.userId}`);
    expect(res.status).toBe(200);
    expect(res.body.data.staff).toMatchObject({
      id: member.userId.toString(),
      status: 'active',
      role: { slug: 'support', name: 'Support' },
      invitation: null,
    });

    const customer = await signedInAccount(app, { accountType: 'customer' });
    expectError(await owner.get(`${BASE}/${customer.userId}`), 404, 'STAFF_NOT_FOUND');
    expectError(await owner.get(`${BASE}/${UNKNOWN_ID}`), 404, 'STAFF_NOT_FOUND');
    expectError(await owner.get(`${BASE}/not-an-id`), 400, 'VALIDATION_ERROR');
  });
});

describe('POST /admin/staff (invite)', () => {
  it('creates a pending account and emails a set-password link', async () => {
    const owner = await superAdmin();
    const res = await inviteVia(owner, { email: '  New.Staff@Example.com ' });
    expect(res.status).toBe(201);
    expect(res.body.data.staff).toMatchObject({
      email: 'new.staff@example.com',
      status: 'invited',
      role: { slug: 'support' },
      invitation: { expired: false },
      lastLoginAt: null,
    });
    const user = await User.findOne({ email: 'new.staff@example.com' }).select('+passwordHash');
    expect(user).toMatchObject({ accountType: 'staff', status: 'invited', emailVerifiedAt: null });
    expect(user.passwordHash.startsWith('$argon2')).toBe(false); // nothing can verify against it
    expect(
      await AuthToken.countDocuments({ user: user._id, type: AUTH_TOKEN_TYPES.STAFF_INVITE }),
    ).toBe(1);
    expect(await mail.inbox('new.staff@example.com')).toHaveLength(1);
  });

  it('EMAIL_IN_USE for a customer email: the customer is never converted', async () => {
    const owner = await superAdmin();
    const customerId = await accountWithPassword({
      accountType: 'customer',
      email: 'ada@example.com',
    });
    expectError(await inviteVia(owner, { email: 'ada@example.com' }), 409, 'EMAIL_IN_USE');
    const customer = await User.findById(customerId);
    expect(customer).toMatchObject({ accountType: 'customer', role: null, status: 'active' });
    expect(await mail.inbox('ada@example.com')).toHaveLength(0);
  });

  it('EMAIL_IN_USE for existing, pending and removed staff', async () => {
    const owner = await superAdmin();
    await accountWithPassword({ email: 'staff@example.com', roleSlug: 'support' });
    await accountWithPassword({
      email: 'gone@example.com',
      roleSlug: 'support',
      status: 'deleted',
    });
    expect((await inviteVia(owner)).status).toBe(201);
    for (const email of ['staff@example.com', 'gone@example.com', 'new.staff@example.com']) {
      expectError(await inviteVia(owner, { email }), 409, 'EMAIL_IN_USE');
    }
  });

  it('concurrent invites for the same email: exactly one succeeds', async () => {
    const owner = await superAdmin();
    const results = await Promise.all([inviteVia(owner), inviteVia(owner), inviteVia(owner)]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409]);
    expect(await User.countDocuments({ email: 'new.staff@example.com' })).toBe(1);
  });

  it('validates the role and the body', async () => {
    const owner = await superAdmin();
    expectError(await inviteVia(owner, { roleId: UNKNOWN_ID }), 404, 'ROLE_NOT_FOUND');
    expectError(await inviteVia(owner, { accountType: 'staff' }), 400, 'VALIDATION_ERROR');
    expectError(await inviteVia(owner, { status: 'active' }), 400, 'VALIDATION_ERROR');
    expectError(await inviteVia(owner, { email: 'nope' }), 400, 'VALIDATION_ERROR');
    expect(await User.countDocuments({ email: 'new.staff@example.com' })).toBe(0);
  });

  it('only a Super Admin can invite a Super Admin', async () => {
    const manager = await staffManager(ALL_PERMISSIONS);
    const res = await inviteVia(manager, { roleId: roles.super_admin.id });
    expectError(res, 403, 'ESCALATION_FORBIDDEN');
    expect((await inviteVia(await superAdmin(), { roleId: roles.super_admin.id })).status).toBe(
      201,
    );
  });

  it('cannot invite into a role with permissions the inviter lacks', async () => {
    const manager = await staffManager([P.ORDER_READ]);
    const res = await inviteVia(manager, { roleId: roles.support.id });
    expectError(res, 403, 'ESCALATION_FORBIDDEN');
    expect(res.body.error.details.map((d) => d.message)).toContain(P.REVIEW_MODERATE);
    const limited = await Role.create({
      name: 'Reader',
      slug: 'reader',
      permissions: [P.ORDER_READ],
    });
    expect((await inviteVia(manager, { roleId: limited.id })).status).toBe(201);
  });

  it('503 EMAIL_NOT_CONFIGURED and nothing created when email is off', async () => {
    const owner = await superAdmin();
    mail.disable();
    try {
      expectError(await inviteVia(owner), 503, 'EMAIL_NOT_CONFIGURED');
    } finally {
      mail.enable();
    }
    expect(await User.countDocuments({ email: 'new.staff@example.com' })).toBe(0);
  });
});

describe('PATCH /admin/staff/:staffId: role changes', () => {
  it('changes the role, revokes their sessions, and the new permissions apply', async () => {
    const owner = await superAdmin();
    const member = await staff(SYSTEM_ROLES.SUPPORT);
    const res = await owner.patch(`${BASE}/${member.userId}`, { roleId: roles.catalog_manager.id });
    expect(res.status).toBe(200);
    expect(res.body.data.staff.role.slug).toBe('catalog_manager');
    expect(await isLive(member)).toBe(false);
    expect(await Session.countDocuments({ user: member.userId, revokedAt: null })).toBe(0);
    expect(await isLive(owner)).toBe(true); // the actor is not affected
  });

  it('the same role again is a no-op (sessions kept)', async () => {
    const owner = await superAdmin();
    const member = await staff(SYSTEM_ROLES.SUPPORT);
    const res = await owner.patch(`${BASE}/${member.userId}`, { roleId: roles.support.id });
    expect(res.status).toBe(200);
    expect(await isLive(member)).toBe(true);
  });

  it('nobody can change their own role', async () => {
    const owner = await superAdmin();
    const res = await owner.patch(`${BASE}/${owner.userId}`, { roleId: roles.support.id });
    expectError(res, 403, 'SELF_ACTION_FORBIDDEN');
    expect((await User.findById(owner.userId)).role.equals(roles.super_admin._id)).toBe(true);
  });

  it('only a Super Admin can assign Super Admin', async () => {
    const manager = await staffManager(ALL_PERMISSIONS);
    const member = await staff(SYSTEM_ROLES.SUPPORT);
    const denied = await manager.patch(`${BASE}/${member.userId}`, {
      roleId: roles.super_admin.id,
    });
    expectError(denied, 403, 'ESCALATION_FORBIDDEN');
    expect(await isLive(member)).toBe(true);

    const owner = await superAdmin();
    const ok = await owner.patch(`${BASE}/${member.userId}`, { roleId: roles.super_admin.id });
    expect(ok.status).toBe(200);
    expect(ok.body.data.staff.role.slug).toBe('super_admin');
  });

  it('cannot assign a role with permissions the actor lacks', async () => {
    const manager = await staffManager([P.ORDER_READ, P.CUSTOMER_READ]);
    const reader = await Role.create({
      name: 'Reader',
      slug: 'reader',
      permissions: [P.ORDER_READ],
    });
    const member = await signedInAccount(app, { roleId: reader._id });
    const res = await manager.patch(`${BASE}/${member.userId}`, { roleId: roles.admin.id });
    expectError(res, 403, 'ESCALATION_FORBIDDEN');
    expect((await User.findById(member.userId)).role.equals(reader._id)).toBe(true);
  });

  it('cannot manage staff who hold permissions the actor lacks, or a Super Admin', async () => {
    const manager = await staffManager([P.ORDER_READ]);
    const admin = await staff(SYSTEM_ROLES.ADMIN);
    const owner = await superAdmin();
    for (const target of [admin, owner]) {
      expectError(
        await manager.patch(`${BASE}/${target.userId}`, { status: 'suspended' }),
        403,
        'ESCALATION_FORBIDDEN',
      );
      expectError(await manager.delete(`${BASE}/${target.userId}`), 403, 'ESCALATION_FORBIDDEN');
      expect(await isLive(target)).toBe(true);
    }
  });

  it('a custom role holding every permission still cannot manage a Super Admin', async () => {
    const manager = await staffManager(ALL_PERMISSIONS);
    const owner = await superAdmin();
    const res = await manager.patch(`${BASE}/${owner.userId}`, { status: 'suspended' });
    expectError(res, 403, 'ESCALATION_FORBIDDEN');
    expect(res.body.error.message).toMatch(/Only a Super Admin/);
    expectError(await manager.delete(`${BASE}/${owner.userId}`), 403, 'ESCALATION_FORBIDDEN');
    expect(await isLive(owner)).toBe(true);
  });

  it('a custom staff manager can manage staff within their own permissions', async () => {
    const manager = await staffManager([P.ORDER_READ, P.ORDER_UPDATE]);
    const reader = await Role.create({
      name: 'Reader',
      slug: 'reader',
      permissions: [P.ORDER_READ],
    });
    const member = await signedInAccount(app, { roleId: reader._id });
    const res = await manager.patch(`${BASE}/${member.userId}`, { status: 'suspended' });
    expect(res.status).toBe(200);
  });

  it('validates the role and the body', async () => {
    const owner = await superAdmin();
    const member = await staff(SYSTEM_ROLES.SUPPORT);
    expectError(
      await owner.patch(`${BASE}/${member.userId}`, { roleId: UNKNOWN_ID }),
      404,
      'ROLE_NOT_FOUND',
    );
    expectError(await owner.patch(`${BASE}/${member.userId}`, {}), 400, 'VALIDATION_ERROR');
    expectError(
      await owner.patch(`${BASE}/${member.userId}`, { status: 'deleted' }),
      400,
      'VALIDATION_ERROR',
    );
    expectError(
      await owner.patch(`${BASE}/${member.userId}`, { status: 'invited' }),
      400,
      'VALIDATION_ERROR',
    );
    expectError(
      await owner.patch(`${BASE}/${member.userId}`, { accountType: 'customer' }),
      400,
      'VALIDATION_ERROR',
    );
    expectError(
      await owner.patch(`${BASE}/${UNKNOWN_ID}`, { status: 'suspended' }),
      404,
      'STAFF_NOT_FOUND',
    );
    const customer = await signedInAccount(app, { accountType: 'customer' });
    expectError(
      await owner.patch(`${BASE}/${customer.userId}`, { status: 'suspended' }),
      404,
      'STAFF_NOT_FOUND',
    );
  });

  it('a pending invitation can get a different role before it is accepted', async () => {
    const owner = await superAdmin();
    const { body } = await inviteVia(owner);
    const res = await owner.patch(`${BASE}/${body.data.staff.id}`, { roleId: roles.admin.id });
    expect(res.status).toBe(200);
    expect(res.body.data.staff).toMatchObject({ status: 'invited', role: { slug: 'admin' } });
    expect(res.body.data.staff.invitation).toMatchObject({ expired: false });
  });
});

describe('PATCH /admin/staff/:staffId: suspend and reactivate', () => {
  it('suspension signs them out at once and blocks sign-in; reactivation restores it', async () => {
    const owner = await superAdmin();
    const email = 'grace@example.com';
    const id = await accountWithPassword({ email, roleSlug: 'support' });
    const client = browser(app);
    expect(
      (await client.post('/api/v1/auth/admin/login', { email, password: PASSWORD })).status,
    ).toBe(200);

    const suspended = await owner.patch(`${BASE}/${id}`, { status: 'suspended' });
    expect(suspended.status).toBe(200);
    expect(suspended.body.data.staff.status).toBe('suspended');
    expectError(await client.get('/api/v1/auth/me'), 401, 'INVALID_TOKEN');
    expectError(await client.post('/api/v1/auth/refresh'), 401, 'INVALID_TOKEN');
    expectError(
      await browser(app).post('/api/v1/auth/admin/login', { email, password: PASSWORD }),
      403,
      'ACCOUNT_SUSPENDED',
    );

    const reactivated = await owner.patch(`${BASE}/${id}`, { status: 'active' });
    expect(reactivated.body.data.staff.status).toBe('active');
    expect(
      (await browser(app).post('/api/v1/auth/admin/login', { email, password: PASSWORD })).status,
    ).toBe(200);
  });

  it('nobody can suspend themselves', async () => {
    const owner = await superAdmin();
    expectError(
      await owner.patch(`${BASE}/${owner.userId}`, { status: 'suspended' }),
      403,
      'SELF_ACTION_FORBIDDEN',
    );
    expect(await isLive(owner)).toBe(true);
  });

  it('a pending invitation cannot be suspended or activated', async () => {
    const owner = await superAdmin();
    const { body } = await inviteVia(owner);
    for (const status of ['suspended', 'active']) {
      expectError(
        await owner.patch(`${BASE}/${body.data.staff.id}`, { status }),
        409,
        'STAFF_STATE_CONFLICT',
      );
    }
  });
});

describe('last active Super Admin', () => {
  // Through the API the actor is always another active Super Admin (self-actions are refused),
  // so these call the service with a principal as `authenticate` builds it, to prove the guard
  // itself holds if the other guards ever change.
  const principal = (id) => ({
    id: id.toString(),
    role: SYSTEM_ROLES.SUPER_ADMIN,
    permissions: ALL_PERMISSIONS,
  });

  it('cannot be demoted, suspended or removed', async () => {
    const only = await superAdmin();
    const actor = principal(UNKNOWN_ID);
    await expect(
      updateStaff(actor, only.userId.toString(), { roleId: roles.admin.id }),
    ).rejects.toMatchObject({ status: 409, code: 'LAST_SUPER_ADMIN' });
    await expect(
      updateStaff(actor, only.userId.toString(), { status: 'suspended' }),
    ).rejects.toMatchObject({ status: 409, code: 'LAST_SUPER_ADMIN' });
    await expect(removeStaff(actor, only.userId.toString())).rejects.toMatchObject({
      status: 409,
      code: 'LAST_SUPER_ADMIN',
    });
    expect(await User.findById(only.userId)).toMatchObject({ status: 'active', deletedAt: null });
    expect(await isLive(only)).toBe(true);
  });

  it('suspended or invited Super Admins do not count as active', async () => {
    const only = await superAdmin();
    await staff(SYSTEM_ROLES.SUPER_ADMIN, { status: 'suspended' });
    await accountWithPassword({
      email: 'pending@example.com',
      roleSlug: 'super_admin',
      status: 'invited',
    });
    await expect(
      updateStaff(principal(UNKNOWN_ID), only.userId.toString(), { status: 'suspended' }),
    ).rejects.toMatchObject({ code: 'LAST_SUPER_ADMIN' });
  });

  it('with two Super Admins one can demote, suspend or remove the other', async () => {
    const a = await superAdmin();
    const b = await superAdmin();
    const res = await a.patch(`${BASE}/${b.userId}`, { roleId: roles.admin.id });
    expect(res.status).toBe(200);
    // Now `a` is the last one; `b` (admin) has no staff:manage, and `a` cannot act on itself.
    expectError(
      await a.patch(`${BASE}/${a.userId}`, { status: 'suspended' }),
      403,
      'SELF_ACTION_FORBIDDEN',
    );
  });

  it('two Super Admins suspending each other at once: one always stays active', async () => {
    const a = await superAdmin();
    const b = await superAdmin();
    const results = await Promise.all([
      a.patch(`${BASE}/${b.userId}`, { status: 'suspended' }),
      b.patch(`${BASE}/${a.userId}`, { status: 'suspended' }),
    ]);
    const statuses = results.map((r) => r.status);
    expect(statuses).toContain(200);
    const active = await User.countDocuments({
      role: roles.super_admin._id,
      status: 'active',
      deletedAt: null,
    });
    expect(active).toBe(1);
    const loser = results.find((r) => r.status !== 200);
    expect([401, 409]).toContain(loser.status);
  });
});

describe('DELETE /admin/staff/:staffId', () => {
  it('soft-deletes active staff, revokes their sessions and keeps the email reserved', async () => {
    const owner = await superAdmin();
    const email = 'grace@example.com';
    const id = await accountWithPassword({ email, roleSlug: 'support' });
    const client = browser(app);
    await client.post('/api/v1/auth/admin/login', { email, password: PASSWORD });

    const res = await owner.delete(`${BASE}/${id}`);
    expect(res.status).toBe(204);
    const user = await User.findById(id);
    expect(user.status).toBe('deleted');
    expect(user.deletedAt).toBeInstanceOf(Date);
    expectError(await client.get('/api/v1/auth/me'), 401, 'INVALID_TOKEN');
    // Revoked in the database too, not only refused because the account is deleted.
    expect(await Session.countDocuments({ user: id, revokedAt: null })).toBe(0);
    expectError(await owner.get(`${BASE}/${id}`), 404, 'STAFF_NOT_FOUND');
    expectError(
      await browser(app).post('/api/v1/auth/admin/login', { email, password: PASSWORD }),
      401,
      'INVALID_CREDENTIALS',
    );
    expectError(await inviteVia(owner, { email }), 409, 'EMAIL_IN_USE');
    expectError(await owner.delete(`${BASE}/${id}`), 404, 'STAFF_NOT_FOUND');
  });

  it('removing a pending invitation cancels it and frees the email', async () => {
    const owner = await superAdmin();
    const { body } = await inviteVia(owner);
    const id = body.data.staff.id;
    expect((await owner.delete(`${BASE}/${id}`)).status).toBe(204);
    expect(await User.countDocuments({ _id: id })).toBe(0);
    expect(await AuthToken.countDocuments({ user: id })).toBe(0);
    expect((await inviteVia(owner)).status).toBe(201);
  });

  it('nobody can remove themselves', async () => {
    const owner = await superAdmin();
    expectError(await owner.delete(`${BASE}/${owner.userId}`), 403, 'SELF_ACTION_FORBIDDEN');
    expect((await User.findById(owner.userId)).deletedAt).toBeNull();
  });

  it('removing a role-holder lets the role be deleted afterwards', async () => {
    const owner = await superAdmin();
    const custom = await Role.create({ name: 'Temp', slug: 'temp', permissions: [P.ORDER_READ] });
    const member = await signedInAccount(app, { roleId: custom._id });
    expectError(await owner.delete(`/api/v1/admin/roles/${custom.id}`), 409, 'ROLE_IN_USE');
    expect((await owner.delete(`${BASE}/${member.userId}`)).status).toBe(204);
    expect((await owner.delete(`/api/v1/admin/roles/${custom.id}`)).status).toBe(204);
  });
});

describe('POST /admin/staff/:staffId/resend-invite', () => {
  it('sends a new link for a pending invitation', async () => {
    const owner = await superAdmin();
    const { body } = await inviteVia(owner);
    const res = await owner.post(`${BASE}/${body.data.staff.id}/resend-invite`);
    expect(res.status).toBe(200);
    expect(res.body.data.staff.invitation).toMatchObject({ expired: false });
    expect(await mail.inbox('new.staff@example.com')).toHaveLength(2);
    expect(await AuthToken.countDocuments({ user: body.data.staff.id, usedAt: null })).toBe(1); // the earlier link was replaced
  });

  it('refuses accounts that already accepted', async () => {
    const owner = await superAdmin();
    const member = await staff(SYSTEM_ROLES.SUPPORT);
    expectError(
      await owner.post(`${BASE}/${member.userId}/resend-invite`),
      409,
      'STAFF_STATE_CONFLICT',
    );
    expectError(await owner.post(`${BASE}/${UNKNOWN_ID}/resend-invite`), 404, 'STAFF_NOT_FOUND');
  });

  it('shows an expired invitation as expired, and a resend renews it', async () => {
    const owner = await superAdmin();
    const { body } = await inviteVia(owner);
    const id = body.data.staff.id;
    await AuthToken.updateOne({ user: id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await owner.get(`${BASE}/${id}`)).body.data.staff.invitation.expired).toBe(true);
    await owner.post(`${BASE}/${id}/resend-invite`);
    expect((await owner.get(`${BASE}/${id}`)).body.data.staff.invitation.expired).toBe(false);
  });

  it('only a Super Admin can resend a Super Admin invitation', async () => {
    const owner = await superAdmin();
    const { body } = await inviteVia(owner, { roleId: roles.super_admin.id });
    const manager = await staffManager(ALL_PERMISSIONS);
    expectError(
      await manager.post(`${BASE}/${body.data.staff.id}/resend-invite`),
      403,
      'ESCALATION_FORBIDDEN',
    );
  });
});
