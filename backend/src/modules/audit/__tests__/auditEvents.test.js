import mongoose from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import { Session } from '../../auth/session.model.js';
import { Role } from '../../roles/role.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { User } from '../../users/user.model.js';
import { updateStaff } from '../../staff/staff.service.js';
import { AuditLog } from '../auditLog.model.js';
import { resetAccessDeniedThrottle } from '../audit.service.js';
import {
  browser,
  createTestApp,
  ORIGIN,
  parseSetCookies,
  PASSWORD,
} from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { tokenFromEmail, useTestMailer } from '../../../../tests/helpers/testMailer.js';
import { accountWithPassword, signedInAccount } from '../../../../tests/helpers/staff.js';

useTestDatabase();
const mail = useTestMailer();
const app = createTestApp();

const STAFF = '/api/v1/admin/staff';
const ROLES = '/api/v1/admin/roles';
const NEW_PASSWORD = 'a brand new passphrase';
const UA = 'AuditTest/1.0';

let roles;
beforeEach(async () => {
  await seedSystemRoles();
  roles = Object.fromEntries((await Role.find()).map((r) => [r.slug, r]));
  resetAccessDeniedThrottle();
  vi.restoreAllMocks();
});

const superAdmin = () => signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPER_ADMIN });
const staffWith = (roleSlug) => signedInAccount(app, { roleSlug });
const entries = (filter = {}) => AuditLog.find(filter).sort({ createdAt: 1, _id: 1 }).lean();
const one = async (action) => {
  const found = await entries({ action });
  expect(found, `exactly one ${action}`).toHaveLength(1);
  return found[0];
};
const actorEmailOf = async (account) => (await User.findById(account.userId).lean()).email;

async function invite(actor, email = 'new.staff@example.com', roleId = roles.support.id) {
  const res = await actor.post(STAFF, { name: 'New Staff', email, roleId }).set('User-Agent', UA);
  expect(res.status).toBe(201);
  const [message] = await mail.inbox(email);
  return { res, id: res.body.data.staff.id, token: tokenFromEmail(message) };
}

const adminLogin = (client, email, password = PASSWORD) =>
  client.post('/api/v1/auth/admin/login', { email, password });

// ---------------------------------------------------------------------------------------------

describe('staff management events', () => {
  it('invitation: actor, target, safe metadata and the request context', async () => {
    const owner = await superAdmin();
    const { res, id, token } = await invite(owner);
    const entry = await one('staff.invited');
    expect(entry).toMatchObject({
      outcome: 'success',
      actorType: 'staff',
      actorEmail: await actorEmailOf(owner),
      actorRole: 'super_admin',
      targetType: 'staff',
      metadata: {
        email: 'new.staff@example.com',
        role: { id: roles.support.id, slug: 'support', name: 'Support' },
        expiresInHours: 72,
      },
      userAgent: UA,
      requestId: res.headers['x-request-id'],
    });
    expect(entry.actor.equals(owner.userId)).toBe(true);
    expect(entry.targetId.toString()).toBe(id);
    expect(entry.ipAddress).toBeTruthy();
    expect(JSON.stringify(entry)).not.toContain(token);
  });

  it('resend and acceptance', async () => {
    const owner = await superAdmin();
    const { id } = await invite(owner);
    expect((await owner.post(`${STAFF}/${id}/resend-invite`)).status).toBe(200);
    const [, second] = await mail.inbox('new.staff@example.com');
    const token = tokenFromEmail(second);
    const resent = await one('staff.invite_resent');
    expect(resent.targetId.toString()).toBe(id);

    const accepted = await request(app)
      .post('/api/v1/auth/admin/accept-invite')
      .set('Origin', ORIGIN)
      .send({ token, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
    expect(accepted.status).toBe(200);
    const entry = await one('staff.invite_accepted');
    // The new staff member is the actor: they accepted it themselves.
    expect(entry).toMatchObject({
      actorType: 'staff',
      actorEmail: 'new.staff@example.com',
      actorRole: 'support',
      targetType: 'staff',
      metadata: { role: { id: roles.support.id, slug: 'support' } },
    });
    expect(entry.actor.toString()).toBe(id);
    expect(entry.targetId.toString()).toBe(id);
    const dump = JSON.stringify(await entries());
    expect(dump).not.toContain(token);
    expect(dump).not.toContain(NEW_PASSWORD);
  });

  it('a failed acceptance (used link) records nothing and changes nothing', async () => {
    const owner = await superAdmin();
    const { token } = await invite(owner);
    const body = { token, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD };
    const accept = () =>
      request(app).post('/api/v1/auth/admin/accept-invite').set('Origin', ORIGIN).send(body);
    expect((await accept()).status).toBe(200);
    expect((await accept()).status).toBe(400);
    expect(await entries({ action: 'staff.invite_accepted' })).toHaveLength(1);
  });

  it('role change: before/after roles and the number of revoked sessions', async () => {
    const owner = await superAdmin();
    const target = await staffWith(SYSTEM_ROLES.SUPPORT);
    const res = await owner.patch(`${STAFF}/${target.userId}`, { roleId: roles.admin.id });
    expect(res.status).toBe(200);
    const entry = await one('staff.role_changed');
    expect(entry.metadata).toMatchObject({
      before: { role: { id: roles.support.id, slug: 'support' } },
      after: { role: { id: roles.admin.id, slug: 'admin' } },
      revokedSessions: 1,
    });
    expect(entry.targetId.equals(target.userId)).toBe(true);
  });

  it('suspension and reactivation, and two changes in one request', async () => {
    const owner = await superAdmin();
    const target = await staffWith(SYSTEM_ROLES.SUPPORT);
    await owner.patch(`${STAFF}/${target.userId}`, { status: 'suspended' });
    const suspended = await one('staff.suspended');
    expect(suspended.metadata).toMatchObject({
      before: { status: 'active' },
      after: { status: 'suspended' },
      revokedSessions: 1,
    });
    await owner.patch(`${STAFF}/${target.userId}`, { status: 'active' });
    const reactivated = await one('staff.reactivated');
    expect(reactivated.metadata).toMatchObject({
      before: { status: 'suspended' },
      after: { status: 'active' },
      revokedSessions: 0,
    });

    await owner.patch(`${STAFF}/${target.userId}`, {
      roleId: roles.catalog_manager.id,
      status: 'suspended',
    });
    expect(await entries({ action: 'staff.role_changed' })).toHaveLength(1);
    expect(await entries({ action: 'staff.suspended' })).toHaveLength(2);
  });

  it('unchanged values record nothing', async () => {
    const owner = await superAdmin();
    const target = await staffWith(SYSTEM_ROLES.SUPPORT);
    const before = await AuditLog.countDocuments();
    await owner.patch(`${STAFF}/${target.userId}`, {
      roleId: roles.support.id,
      status: 'active',
    });
    expect(await AuditLog.countDocuments()).toBe(before);
  });

  it('removal and invitation cancellation', async () => {
    const owner = await superAdmin();
    const target = await staffWith(SYSTEM_ROLES.SUPPORT);
    expect((await owner.delete(`${STAFF}/${target.userId}`)).status).toBe(204);
    const removed = await one('staff.removed');
    expect(removed.metadata).toMatchObject({
      role: { slug: 'support' },
      before: { status: 'active' },
      revokedSessions: 1,
    });

    const { id } = await invite(owner);
    expect((await owner.delete(`${STAFF}/${id}`)).status).toBe(204);
    const cancelled = await one('staff.invite_cancelled');
    // The account is gone; the audit entry keeps who it was.
    expect(cancelled.metadata).toMatchObject({ email: 'new.staff@example.com' });
    expect(await User.exists({ _id: id })).toBeNull();
  });

  it('guard refusals are recorded as denied attempts; the change is not made', async () => {
    const owner = await superAdmin();
    // Self action
    const self = await owner.patch(`${STAFF}/${owner.userId}`, { status: 'suspended' });
    expect(self.status).toBe(403);
    const selfDenied = await one('staff.update_denied');
    expect(selfDenied).toMatchObject({
      outcome: 'denied',
      metadata: { code: 'SELF_ACTION_FORBIDDEN', requested: { status: 'suspended' } },
    });
    expect(await AuditLog.exists({ action: 'staff.suspended' })).toBeNull();

    // Escalation: a staff manager without order:refund cannot invite an Order Manager.
    const managerRole = await Role.create({
      name: 'Staff Manager',
      slug: 'staff_manager',
      permissions: [P.STAFF_MANAGE],
    });
    const manager = await signedInAccount(app, { roleId: managerRole._id });
    const res = await manager.post(STAFF, {
      name: 'X',
      email: 'x@example.com',
      roleId: roles.order_manager.id,
    });
    expect(res.status).toBe(403);
    const inviteDenied = await one('staff.invite_denied');
    expect(inviteDenied.metadata.code).toBe('ESCALATION_FORBIDDEN');
    expect(inviteDenied.metadata.missingPermissions).toContain(P.ORDER_REFUND);
    expect(inviteDenied.metadata.email).toBe('x@example.com');

    // Removing yourself
    expect((await owner.delete(`${STAFF}/${owner.userId}`)).status).toBe(403);
    expect((await one('staff.remove_denied')).metadata.code).toBe('SELF_ACTION_FORBIDDEN');
  });

  it('the last Super Admin guard is recorded as denied', async () => {
    const only = await superAdmin();
    const actor = {
      id: new mongoose.Types.ObjectId().toString(),
      accountType: 'staff',
      email: 'ghost@example.com',
      role: SYSTEM_ROLES.SUPER_ADMIN,
      permissions: [],
    };
    await expect(
      updateStaff(actor, only.userId.toString(), { status: 'suspended' }),
    ).rejects.toMatchObject({ code: 'LAST_SUPER_ADMIN' });
    const denied = await one('staff.update_denied');
    expect(denied.metadata.code).toBe('LAST_SUPER_ADMIN');
    expect(await AuditLog.exists({ action: 'staff.suspended' })).toBeNull();
  });

  it('not-found and validation errors are not audit events', async () => {
    const owner = await superAdmin();
    await owner.patch(`${STAFF}/0123456789abcdef01234567`, { status: 'suspended' });
    await owner.patch(`${STAFF}/not-an-id`, { status: 'suspended' });
    await owner.post(STAFF, { name: 'X' });
    expect(await AuditLog.countDocuments()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------

describe('role management events', () => {
  it('create, permission change, description change, rename and delete', async () => {
    const owner = await superAdmin();
    const created = await owner.post(ROLES, {
      name: 'Editor',
      description: 'Edits things',
      permissions: [P.PRODUCT_READ, P.PRODUCT_UPDATE],
    });
    expect(created.status).toBe(201);
    const id = created.body.data.role.id;
    expect((await one('role.created')).metadata).toEqual({
      name: 'Editor',
      slug: 'editor',
      description: 'Edits things',
      permissions: [P.PRODUCT_READ, P.PRODUCT_UPDATE],
    });

    await owner.patch(`${ROLES}/${id}`, {
      permissions: [P.PRODUCT_READ, P.CATEGORY_READ],
      description: 'Reads things',
      name: 'Reader',
    });
    expect((await one('role.permissions_changed')).metadata).toEqual({
      before: [P.PRODUCT_READ, P.PRODUCT_UPDATE],
      after: [P.PRODUCT_READ, P.CATEGORY_READ],
      added: [P.CATEGORY_READ],
      removed: [P.PRODUCT_UPDATE],
      slug: 'editor',
    });
    expect((await one('role.description_changed')).metadata).toMatchObject({
      before: 'Edits things',
      after: 'Reads things',
    });
    expect((await one('role.renamed')).metadata).toMatchObject({
      before: 'Editor',
      after: 'Reader',
    });

    // Same values again: nothing new.
    const count = await AuditLog.countDocuments();
    await owner.patch(`${ROLES}/${id}`, {
      permissions: [P.CATEGORY_READ, P.PRODUCT_READ],
      description: 'Reads things',
    });
    expect(await AuditLog.countDocuments()).toBe(count);

    expect((await owner.delete(`${ROLES}/${id}`)).status).toBe(204);
    const deleted = await one('role.deleted');
    expect(deleted.metadata).toMatchObject({ name: 'Reader', slug: 'editor' });
    expect(deleted.targetId.toString()).toBe(id);
    expect(deleted.targetType).toBe('role');
  });

  it('refused role changes are recorded as denied', async () => {
    const owner = await superAdmin();
    expect(
      (await owner.patch(`${ROLES}/${roles.super_admin.id}`, { description: 'x' })).status,
    ).toBe(403);
    expect((await one('role.update_denied')).metadata.code).toBe('SYSTEM_ROLE_PROTECTED');
    expect((await owner.delete(`${ROLES}/${roles.support.id}`)).status).toBe(403);
    expect((await one('role.delete_denied')).metadata.code).toBe('SYSTEM_ROLE_PROTECTED');

    const roleManager = await Role.create({
      name: 'Role Manager',
      slug: 'role_manager',
      permissions: [P.ROLE_MANAGE, P.ROLE_READ],
    });
    const manager = await signedInAccount(app, { roleId: roleManager._id });
    const res = await manager.post(ROLES, { name: 'Refunds', permissions: [P.ORDER_REFUND] });
    expect(res.status).toBe(403);
    const denied = await one('role.create_denied');
    expect(denied.metadata).toMatchObject({
      code: 'ESCALATION_FORBIDDEN',
      missingPermissions: [P.ORDER_REFUND],
      name: 'Refunds',
    });
    expect(await Role.exists({ slug: 'refunds' })).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------

describe('authentication and session events', () => {
  const STAFF_EMAIL = 'grace@example.com';

  it('successful staff sign-in, linked to the new session', async () => {
    await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.SUPPORT });
    const client = browser(app);
    const res = await adminLogin(client, STAFF_EMAIL).set('User-Agent', UA);
    expect(res.status).toBe(200);
    const entry = await one('auth.admin_login');
    const session = await Session.findOne();
    expect(entry).toMatchObject({
      actorType: 'staff',
      actorEmail: STAFF_EMAIL,
      actorRole: 'support',
      targetType: 'staff',
      userAgent: UA,
      metadata: { sessionId: session.id },
    });
    const cookies = parseSetCookies(res);
    const dump = JSON.stringify(await entries());
    expect(dump).not.toContain(cookies[env.ACCESS_COOKIE_NAME].value);
    expect(dump).not.toContain(cookies[env.REFRESH_COOKIE_NAME].value);
    expect(dump).not.toContain(PASSWORD);
  });

  it('failed staff sign-ins on known accounts, with the reason; never the password', async () => {
    const id = await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.SUPPORT });
    await accountWithPassword({
      email: 'away@example.com',
      roleSlug: SYSTEM_ROLES.SUPPORT,
      status: 'suspended',
    });
    await accountWithPassword({
      email: 'pending@example.com',
      roleSlug: SYSTEM_ROLES.SUPPORT,
      status: 'invited',
    });
    const client = browser(app);
    expect((await adminLogin(client, STAFF_EMAIL, 'wrong password!!')).status).toBe(401);
    expect((await adminLogin(client, 'away@example.com')).status).toBe(403);
    expect((await adminLogin(client, 'pending@example.com')).status).toBe(401);

    const failed = await entries({ action: 'auth.admin_login_failed' });
    expect(failed.map((e) => e.metadata.reason)).toEqual([
      'wrong_password',
      'suspended',
      'invitation_pending',
    ]);
    for (const e of failed) {
      expect(e).toMatchObject({ outcome: 'failure', actorType: 'anonymous', actor: null });
      expect(e.targetType).toBe('staff');
    }
    expect(failed[0].targetId.equals(id)).toBe(true);
    expect(JSON.stringify(failed)).not.toContain('wrong password!!');
  });

  it('unknown emails and customer emails are not recorded (D6)', async () => {
    await accountWithPassword({ accountType: 'customer', email: 'shopper@example.com' });
    const client = browser(app);
    expect((await adminLogin(client, 'nobody@example.com')).status).toBe(401);
    expect((await adminLogin(client, 'shopper@example.com')).status).toBe(401);
    // Routine customer traffic: a customer's own wrong password is not an audit event.
    await client.post('/api/v1/auth/login', {
      email: 'shopper@example.com',
      password: 'wrong password!!',
    });
    expect(await AuditLog.countDocuments()).toBe(0);
  });

  it('a lockout is recorded for staff and for customers', async () => {
    const staffId = await accountWithPassword({
      email: STAFF_EMAIL,
      roleSlug: SYSTEM_ROLES.SUPPORT,
    });
    const customerId = await accountWithPassword({
      accountType: 'customer',
      email: 'shopper@example.com',
    });
    const client = browser(app);
    for (let i = 0; i < 10; i += 1) {
      await adminLogin(client, STAFF_EMAIL, 'wrong password!!');
      await client.post('/api/v1/auth/login', {
        email: 'shopper@example.com',
        password: 'wrong password!!',
      });
    }
    const locked = await entries({ action: 'auth.account_locked' });
    expect(locked.map((e) => [e.targetType, e.targetId.toString()])).toEqual([
      ['staff', staffId.toString()],
      ['user', customerId.toString()],
    ]);
    // Signing in while locked is a recorded failure too.
    expect((await adminLogin(client, STAFF_EMAIL)).status).toBe(423);
    const last = (await entries({ action: 'auth.admin_login_failed' })).at(-1);
    expect(last.metadata.reason).toBe('locked');
  });

  it('staff sign-out is recorded; customer sign-out and empty sign-out are not', async () => {
    await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.SUPPORT });
    const client = browser(app);
    await adminLogin(client, STAFF_EMAIL);
    const session = await Session.findOne();
    expect((await client.post('/api/v1/auth/logout')).status).toBe(204);
    const entry = await one('auth.logout');
    expect(entry).toMatchObject({ actorType: 'staff', actorEmail: STAFF_EMAIL });
    expect(entry.metadata.sessionIds).toEqual([session.id]);
    // A second sign-out revokes nothing and records nothing.
    expect((await client.post('/api/v1/auth/logout')).status).toBe(204);
    expect(await entries({ action: 'auth.logout' })).toHaveLength(1);

    await accountWithPassword({ accountType: 'customer', email: 'shopper@example.com' });
    const shopper = browser(app);
    await shopper.post('/api/v1/auth/login', { email: 'shopper@example.com', password: PASSWORD });
    expect((await shopper.post('/api/v1/auth/logout')).status).toBe(204);
    expect(await entries({ action: 'auth.logout' })).toHaveLength(1);
  });

  it('refresh-token reuse is recorded with the revoked session family', async () => {
    const id = await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.SUPPORT });
    const client = browser(app);
    const login = await adminLogin(client, STAFF_EMAIL);
    const stolen = parseSetCookies(login)[env.REFRESH_COOKIE_NAME].value;
    await client.post('/api/v1/auth/refresh');
    await Session.updateMany(
      { replacedBy: mongoose.trusted({ $ne: null }) },
      { rotatedAt: new Date(Date.now() - 60_000) },
    );
    const attack = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${stolen}`);
    expect(attack.status).toBe(401);
    const entry = await one('auth.refresh_reuse_detected');
    expect(entry).toMatchObject({
      outcome: 'failure',
      actorType: 'anonymous',
      targetType: 'staff',
      // The rotated session and its replacement (the legitimate user's) are both revoked.
      metadata: { revokedSessions: 2 },
    });
    expect(entry.targetId.equals(id)).toBe(true);
    expect(JSON.stringify(entry)).not.toContain(stolen);
  });

  it('staff password changes are recorded; customer ones are not', async () => {
    await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.SUPPORT });
    const client = browser(app);
    await adminLogin(client, STAFF_EMAIL);
    const body = { currentPassword: PASSWORD, newPassword: NEW_PASSWORD };
    const res = await client.post('/api/v1/auth/change-password', {
      ...body,
      confirmPassword: NEW_PASSWORD,
    });
    expect(res.status).toBe(200);
    const entry = await one('auth.password_changed');
    expect(entry).toMatchObject({ actorEmail: STAFF_EMAIL, actorRole: 'support' });
    const dump = JSON.stringify(await entries());
    expect(dump).not.toContain(NEW_PASSWORD);
    expect(dump).not.toContain(PASSWORD);

    await accountWithPassword({ accountType: 'customer', email: 'shopper@example.com' });
    const shopper = browser(app);
    await shopper.post('/api/v1/auth/login', { email: 'shopper@example.com', password: PASSWORD });
    await shopper.post('/api/v1/auth/change-password', {
      ...body,
      confirmPassword: NEW_PASSWORD,
    });
    expect(await entries({ action: 'auth.password_changed' })).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------

describe('access-denied events', () => {
  it('staff missing a permission: recorded once per route and window, without ids', async () => {
    const support = await staffWith(SYSTEM_ROLES.SUPPORT);
    expect((await support.get(`${ROLES}/${roles.admin.id}`)).status).toBe(403);
    expect((await support.get(`${ROLES}/${roles.admin.id}`)).status).toBe(403);
    expect((await support.get(STAFF)).status).toBe(403);
    const denied = await entries({ action: 'access.permission_denied' });
    expect(denied.map((e) => e.metadata.route)).toEqual([
      '/api/v1/admin/roles/:roleId',
      '/api/v1/admin/staff',
    ]);
    expect(denied[0]).toMatchObject({
      outcome: 'denied',
      actorType: 'staff',
      actorRole: 'support',
      metadata: { method: 'GET', requiredPermissions: [P.ROLE_READ] },
    });
    expect(JSON.stringify(denied)).not.toContain(roles.admin.id);
  });

  it('customers on the admin API are recorded; anonymous requests are not', async () => {
    const customer = await signedInAccount(app, { accountType: 'customer' });
    expect((await customer.get(STAFF)).status).toBe(403);
    expect((await browser(app).get(STAFF)).status).toBe(401);
    const denied = await entries();
    expect(denied).toHaveLength(1);
    expect(denied[0]).toMatchObject({
      action: 'access.admin_denied',
      actorType: 'customer',
      metadata: { method: 'GET', path: '/api/v1/admin/staff', reason: 'not_staff' },
    });
  });
});

// ---------------------------------------------------------------------------------------------

describe('audit failures', () => {
  const failNextAuditWrite = () =>
    vi.spyOn(AuditLog, 'create').mockRejectedValueOnce(new Error('audit store unavailable'));

  it('an admin change is not committed without its audit entry', async () => {
    const owner = await superAdmin();
    const target = await staffWith(SYSTEM_ROLES.SUPPORT);
    vi.spyOn(logger, 'error').mockImplementation(() => {});
    failNextAuditWrite();
    const res = await owner.patch(`${STAFF}/${target.userId}`, { status: 'suspended' });
    expect(res.status).toBe(500);
    const user = await User.findById(target.userId).lean();
    expect(user.status).toBe('active');
    expect(await Session.countDocuments({ user: target.userId, revokedAt: null })).toBe(1);

    failNextAuditWrite();
    const role = await owner.post(ROLES, { name: 'Editor', permissions: [P.PRODUCT_READ] });
    expect(role.status).toBe(500);
    expect(await Role.exists({ slug: 'editor' })).toBeNull();

    failNextAuditWrite();
    const invited = await owner.post(STAFF, {
      name: 'X',
      email: 'x@example.com',
      roleId: roles.support.id,
    });
    expect(invited.status).toBe(500);
    expect(await User.exists({ email: 'x@example.com' })).toBeNull();
    expect(await mail.inbox('x@example.com')).toHaveLength(0);
  });

  it('a staff sign-in is not completed without its audit entry', async () => {
    await accountWithPassword({ email: 'grace@example.com', roleSlug: SYSTEM_ROLES.SUPPORT });
    vi.spyOn(logger, 'error').mockImplementation(() => {});
    failNextAuditWrite();
    const res = await adminLogin(browser(app), 'grace@example.com');
    expect(res.status).toBe(500);
    expect(parseSetCookies(res)[env.ACCESS_COOKIE_NAME]).toBeUndefined();
    expect(await Session.countDocuments()).toBe(0);
  });

  it('best-effort events: the outcome stands and the failure is logged', async () => {
    await accountWithPassword({ email: 'grace@example.com', roleSlug: SYSTEM_ROLES.SUPPORT });
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const client = browser(app);
    await adminLogin(client, 'grace@example.com');

    failNextAuditWrite();
    expect((await adminLogin(browser(app), 'grace@example.com', 'wrong password!!')).status).toBe(
      401,
    );
    failNextAuditWrite();
    expect((await client.post('/api/v1/auth/logout')).status).toBe(204);
    expect(await Session.countDocuments({ revokedAt: null })).toBe(0);

    const failures = error.mock.calls.filter(([f]) => f?.event === 'audit.write_failed');
    expect(failures.map(([f]) => f.action)).toEqual(['auth.admin_login_failed', 'auth.logout']);
  });
});

describe('transactions', () => {
  it('security-critical entries are written inside the transaction of the change', async () => {
    const original = AuditLog.create.bind(AuditLog);
    const calls = [];
    vi.spyOn(AuditLog, 'create').mockImplementation((docs, options) => {
      const doc = Array.isArray(docs) ? docs[0] : docs;
      calls.push([doc.action, Boolean(options?.session?.inTransaction())]);
      return original(docs, options);
    });

    const owner = await superAdmin();
    const { id, token } = await invite(owner, 'tx@example.com');
    await owner.post(`${STAFF}/${id}/resend-invite`);
    const [, again] = await mail.inbox('tx@example.com');
    await request(app)
      .post('/api/v1/auth/admin/accept-invite')
      .set('Origin', ORIGIN)
      .send({
        token: tokenFromEmail(again),
        password: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      });
    expect(token).not.toBe(tokenFromEmail(again));
    const client = browser(app);
    await adminLogin(client, 'tx@example.com', NEW_PASSWORD);
    await client.post('/api/v1/auth/change-password', {
      currentPassword: NEW_PASSWORD,
      newPassword: 'yet another passphrase',
      confirmPassword: 'yet another passphrase',
    });
    await owner.patch(`${STAFF}/${id}`, { roleId: roles.admin.id, status: 'suspended' });
    await owner.delete(`${STAFF}/${id}`);
    const pending = await invite(owner, 'pending@example.com');
    await owner.delete(`${STAFF}/${pending.id}`);
    const role = await owner.post(ROLES, { name: 'Editor', permissions: [P.PRODUCT_READ] });
    await owner.patch(`${ROLES}/${role.body.data.role.id}`, {
      name: 'Reader',
      description: 'x',
      permissions: [P.CATEGORY_READ],
    });
    await owner.delete(`${ROLES}/${role.body.data.role.id}`);

    expect(calls).toEqual(
      [
        'staff.invited',
        'staff.invite_resent',
        'staff.invite_accepted',
        'auth.admin_login',
        'auth.password_changed',
        'staff.role_changed',
        'staff.suspended',
        'staff.removed',
        'staff.invited',
        'staff.invite_cancelled',
        'role.created',
        'role.permissions_changed',
        'role.renamed',
        'role.description_changed',
        'role.deleted',
      ].map((action) => [action, true]),
    );
  });
});

describe('sensitive data', () => {
  it('a full invite → accept → sign-in → password change flow stores no secrets', async () => {
    const owner = await superAdmin();
    const { token, id } = await invite(owner, 'flow@example.com');
    await request(app)
      .post('/api/v1/auth/admin/accept-invite')
      .set('Origin', ORIGIN)
      .send({ token, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
    const client = browser(app);
    const login = await adminLogin(client, 'flow@example.com', NEW_PASSWORD);
    const cookies = parseSetCookies(login);
    await client.post('/api/v1/auth/change-password', {
      currentPassword: NEW_PASSWORD,
      newPassword: 'yet another passphrase',
      confirmPassword: 'yet another passphrase',
    });
    await client.post('/api/v1/auth/logout');

    const raw = await AuditLog.collection.find().toArray();
    expect(raw.map((e) => e.action)).toEqual([
      'staff.invited',
      'staff.invite_accepted',
      'auth.admin_login',
      'auth.password_changed',
      'auth.logout',
    ]);
    expect(raw.every((e) => e.actor?.toString() === id || e.action === 'staff.invited')).toBe(true);
    const dump = JSON.stringify(raw);
    const { passwordHash } = await User.findById(id).select('+passwordHash').lean();
    for (const secret of [
      token,
      NEW_PASSWORD,
      'yet another passphrase',
      cookies[env.ACCESS_COOKIE_NAME].value,
      cookies[env.REFRESH_COOKIE_NAME].value,
      passwordHash,
    ]) {
      expect(dump).not.toContain(secret);
    }
    // No credential-like field names in any metadata either.
    expect(JSON.stringify(raw.map((e) => e.metadata))).not.toMatch(/password|token|cookie|hash/i);
  });
});
