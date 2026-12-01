import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLE_PERMISSIONS, SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { DEFAULT_AUTH_RATE_LIMITS } from '../../../middleware/rateLimiters.js';
import { hashToken, randomToken } from '../../../lib/tokens.js';
import { Role } from '../../roles/role.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { User } from '../../users/user.model.js';
import { AUTH_TOKEN_TYPES, AuthToken } from '../authToken.model.js';
import { Session } from '../session.model.js';
import {
  browser,
  createTestApp,
  NO_AUTH_RATE_LIMITS,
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

const STAFF_EMAIL = 'grace@example.com';
const NEW_PASSWORD = 'a brand new passphrase';

beforeEach(async () => {
  await seedSystemRoles();
});

const adminLogin = (client, body) => client.post('/api/v1/auth/admin/login', body);
const credentials = (overrides = {}) => ({ email: STAFF_EMAIL, password: PASSWORD, ...overrides });
const acceptInvite = (token, overrides = {}) =>
  request(app)
    .post('/api/v1/auth/admin/accept-invite')
    .set('Origin', ORIGIN)
    .send({ token, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD, ...overrides });

async function invite(email = 'new.staff@example.com', roleSlug = SYSTEM_ROLES.SUPPORT) {
  const owner = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPER_ADMIN });
  const role = await Role.findOne({ slug: roleSlug });
  const res = await owner.post('/api/v1/admin/staff', {
    name: 'New Staff',
    email,
    roleId: role.id,
  });
  expect(res.status).toBe(201);
  const [message] = await mail.inbox(email);
  return { owner, staffId: res.body.data.staff.id, token: tokenFromEmail(message), message };
}

function expectInvalidCredentials(res) {
  expect(res.status).toBe(401);
  expect(res.body.error).toMatchObject({
    code: 'INVALID_CREDENTIALS',
    message: 'Incorrect email or password',
  });
  expect(res.headers['set-cookie']).toBeUndefined();
}

describe('POST /auth/admin/login', () => {
  it('signs staff in with the shared cookies and returns the staff user shape', async () => {
    await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.ORDER_MANAGER });
    const res = await adminLogin(browser(app), credentials());

    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({
      email: STAFF_EMAIL,
      accountType: 'staff',
      role: SYSTEM_ROLES.ORDER_MANAGER,
      roleName: 'Order Manager',
    });
    expect([...res.body.data.user.permissions].sort()).toEqual(
      [...SYSTEM_ROLE_PERMISSIONS[SYSTEM_ROLES.ORDER_MANAGER]].sort(),
    );
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2|failedLogin/);

    const cookies = parseSetCookies(res);
    for (const name of ['at', 'rt']) {
      expect(cookies[name].attributes).toEqual(
        expect.arrayContaining(['httponly', 'samesite=strict']),
      );
    }
    expect(cookies.at.attributes).toContain('path=/api');
    expect(cookies.rt.attributes).toContain('path=/api/v1/auth');
    // Staff sessions are never persistent: the refresh cookie ends with the browser session.
    expect(
      cookies.rt.attributes.some((a) => a.startsWith('max-age') || a.startsWith('expires')),
    ).toBe(false);
    expect(JSON.stringify(res.body)).not.toContain(cookies.at.value);

    const user = await User.findOne({ email: STAFF_EMAIL });
    expect(user.lastLoginAt).toBeInstanceOf(Date);
    expect(await Session.countDocuments({ user: user._id, persistent: false })).toBe(1);
  });

  it('/auth/me, /auth/session and /auth/refresh return the staff shape from the database', async () => {
    await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.SUPPORT });
    const client = browser(app);
    await adminLogin(client, credentials());

    const me = await client.get('/api/v1/auth/me');
    expect(me.body.data.user).toMatchObject({ role: 'support', roleName: 'Support' });
    const session = await client.get('/api/v1/auth/session');
    expect(session.body.data.user).toMatchObject({ role: 'support', accountType: 'staff' });

    // A permission edit applies at once (ADR-014): nothing is cached in the token.
    await Role.updateOne({ slug: 'support' }, { $set: { permissions: [P.DASHBOARD_READ] } });
    const refreshed = await client.post('/api/v1/auth/refresh');
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.user.permissions).toEqual([P.DASHBOARD_READ]);
    expect((await client.get('/api/v1/auth/me')).body.data.user.permissions).toEqual([
      P.DASHBOARD_READ,
    ]);
  });

  it('customers keep their own shape (no role or permissions fields)', async () => {
    await accountWithPassword({ accountType: 'customer', email: 'ada@example.com' });
    const client = browser(app);
    const res = await client.post('/api/v1/auth/login', {
      email: 'ada@example.com',
      password: PASSWORD,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.user).not.toHaveProperty('role');
    expect(res.body.data.user).not.toHaveProperty('permissions');
  });

  it('rejects a wrong password and an unknown email with the same generic error', async () => {
    await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.SUPPORT });
    expectInvalidCredentials(await adminLogin(browser(app), credentials({ password: 'nope' })));
    expectInvalidCredentials(
      await adminLogin(browser(app), credentials({ email: 'nobody@example.com' })),
    );
    expect((await User.findOne({ email: STAFF_EMAIL })).failedLoginAttempts).toBe(1);
  });

  it('rejects customer accounts with INVALID_CREDENTIALS, even with the right password', async () => {
    await accountWithPassword({ accountType: 'customer', email: 'ada@example.com' });
    expectInvalidCredentials(
      await adminLogin(browser(app), { email: 'ada@example.com', password: PASSWORD }),
    );
    expectInvalidCredentials(
      await adminLogin(browser(app), { email: 'ada@example.com', password: 'wrong' }),
    );
    // The staff login never touches a customer's lockout counter.
    expect((await User.findOne({ email: 'ada@example.com' })).failedLoginAttempts).toBe(0);
    expect(await Session.countDocuments()).toBe(0);
  });

  it('staff cannot sign in through the customer login', async () => {
    await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.SUPER_ADMIN });
    expectInvalidCredentials(await browser(app).post('/api/v1/auth/login', credentials()));
  });

  it('suspended staff: 403 ACCOUNT_SUSPENDED only after a correct password', async () => {
    await accountWithPassword({
      email: STAFF_EMAIL,
      roleSlug: SYSTEM_ROLES.ADMIN,
      status: 'suspended',
    });
    expectInvalidCredentials(await adminLogin(browser(app), credentials({ password: 'wrong' })));
    const res = await adminLogin(browser(app), credentials());
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('removed staff and pending invitations look like unknown accounts', async () => {
    await accountWithPassword({
      email: STAFF_EMAIL,
      roleSlug: SYSTEM_ROLES.ADMIN,
      status: 'deleted',
    });
    expectInvalidCredentials(await adminLogin(browser(app), credentials()));
    await accountWithPassword({
      email: 'invited@example.com',
      roleSlug: SYSTEM_ROLES.ADMIN,
      status: 'invited',
    });
    expectInvalidCredentials(
      await adminLogin(browser(app), credentials({ email: 'invited@example.com' })),
    );
  });

  it('staff without a valid role: 403, no session', async () => {
    await accountWithPassword({ email: STAFF_EMAIL });
    const res = await adminLogin(browser(app), credentials());
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(await Session.countDocuments()).toBe(0);
  });

  it('shares the account lockout: 10 failures lock the account, then even the right password gets 423', async () => {
    await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.SUPPORT });
    for (let i = 0; i < 10; i += 1) {
      await adminLogin(browser(app), credentials({ password: `wrong-${i}` }));
    }
    const res = await adminLogin(browser(app), credentials());
    expect(res.status).toBe(423);
    expect(res.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('accepts only { email, password } (no "remember me", no extra fields)', async () => {
    const res = await adminLogin(browser(app), credentials({ rememberMe: true }));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect((await adminLogin(browser(app), { email: 'x' })).status).toBe(400);
  });

  it('requires a trusted Origin', async () => {
    await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.SUPPORT });
    const res = await request(app)
      .post('/api/v1/auth/admin/login')
      .set('Origin', 'https://evil.example')
      .send(credentials());
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INVALID_ORIGIN');
  });

  it('is rate limited per IP + email, more strictly than customer sign-in', async () => {
    const { adminLogin: admin, login } = DEFAULT_AUTH_RATE_LIMITS;
    expect(admin.perIpEmail.limit).toBeLessThan(login.perIpEmail.limit);
    expect(admin.perIp.limit).toBeLessThan(login.perIp.limit);

    const limited = createTestApp({
      authRateLimits: { ...NO_AUTH_RATE_LIMITS, adminLogin: DEFAULT_AUTH_RATE_LIMITS.adminLogin },
    });
    const statuses = [];
    for (let i = 0; i < admin.perIpEmail.limit + 1; i += 1) {
      statuses.push((await adminLogin(browser(limited), credentials())).status);
    }
    expect(statuses.slice(0, -1).every((s) => s === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
    // The customer login has its own, separate budget.
    expect((await browser(limited).post('/api/v1/auth/login', credentials())).status).toBe(401);
  });
});

describe('POST /auth/admin/accept-invite', () => {
  it('invitation → accept → staff sign-in', async () => {
    const { token, message } = await invite('new.staff@example.com', SYSTEM_ROLES.SUPPORT);
    expect(message.subject).toMatch(/invited/i);
    expect(message.text).toContain('Support');
    expect(message.text).toMatch(/72 hours/);
    expect(message.text).toContain(`${ORIGIN}/admin/accept-invite#token=`);

    const res = await acceptInvite(token);
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']).toBeUndefined(); // accepting does not sign in

    const user = await User.findOne({ email: 'new.staff@example.com' });
    expect(user).toMatchObject({ status: 'active', accountType: 'staff' });
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);

    const login = await adminLogin(browser(app), {
      email: 'new.staff@example.com',
      password: NEW_PASSWORD,
    });
    expect(login.status).toBe(200);
    expect(login.body.data.user.role).toBe('support');
  });

  it('stores only the SHA-256 hash of the invitation token', async () => {
    const { token, staffId } = await invite();
    const [record] = await AuthToken.find({ user: staffId, type: AUTH_TOKEN_TYPES.STAFF_INVITE });
    expect(record.tokenHash).toBe(hashToken(token));
    expect(record.tokenHash).not.toContain(token);
    const ttl = record.expiresAt.getTime() - record.createdAt.getTime();
    expect(Math.abs(ttl - 72 * 60 * 60 * 1000)).toBeLessThan(5000);
  });

  it('is single use', async () => {
    const { token } = await invite();
    expect((await acceptInvite(token)).status).toBe(200);
    const again = await acceptInvite(token, {
      password: 'another passphrase',
      confirmPassword: 'another passphrase',
    });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('LINK_USED');
  });

  it('expires after 72 hours and leaves the account pending', async () => {
    const { token, staffId } = await invite();
    await AuthToken.updateOne(
      { user: staffId },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );
    const res = await acceptInvite(token);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('LINK_EXPIRED');
    expect((await User.findById(staffId)).status).toBe('invited');
  });

  it('rejects unknown, malformed and other-purpose tokens', async () => {
    const unknown = await acceptInvite(randomToken());
    expect(unknown.body.error.code).toBe('LINK_INVALID');
    const malformed = await acceptInvite('not-a-token');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');

    // A password-reset token for the same pending account is not an invitation.
    const { staffId } = await invite();
    const resetToken = randomToken();
    await AuthToken.create({
      user: staffId,
      type: AUTH_TOKEN_TYPES.PASSWORD_RESET,
      tokenHash: hashToken(resetToken),
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect((await acceptInvite(resetToken)).body.error.code).toBe('LINK_INVALID');
    expect((await User.findById(staffId)).status).toBe('invited');
  });

  it('an invitation link only works while the account is still a pending invitation', async () => {
    const id = await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.SUPPORT });
    const token = randomToken();
    await AuthToken.create({
      user: id,
      type: AUTH_TOKEN_TYPES.STAFF_INVITE,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 60_000),
    });
    const res = await acceptInvite(token);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('LINK_INVALID');
    // The active account's password did not change, and the link was not used up.
    const login = await adminLogin(browser(app), credentials());
    expect(login.status).toBe(200);
    expect((await AuthToken.findOne({ tokenHash: hashToken(token) })).usedAt).toBeNull();
  });

  it('applies the password policy and confirmation', async () => {
    const { token } = await invite();
    const mismatch = await acceptInvite(token, { confirmPassword: 'something else entirely' });
    expect(mismatch.status).toBe(400);
    const common = await acceptInvite(token, { password: 'password', confirmPassword: 'password' });
    expect(common.status).toBe(400);
    expect((await acceptInvite(token)).status).toBe(200); // the token was not used up
  });

  it('a resent invitation supersedes the earlier link', async () => {
    const { owner, staffId, token: first } = await invite('resend@example.com');
    const res = await owner.post(`/api/v1/admin/staff/${staffId}/resend-invite`);
    expect(res.status).toBe(200);
    const messages = await mail.inbox('resend@example.com');
    const second = tokenFromEmail(messages.at(-1));
    expect(second).not.toBe(first);
    expect((await acceptInvite(first)).body.error.code).toBe('LINK_INVALID');
    expect((await acceptInvite(second)).status).toBe(200);
  });

  it('a cancelled invitation can no longer be accepted', async () => {
    const { owner, staffId, token } = await invite();
    expect((await owner.delete(`/api/v1/admin/staff/${staffId}`)).status).toBe(204);
    expect((await acceptInvite(token)).body.error.code).toBe('LINK_INVALID');
    expect(await User.countDocuments({ _id: staffId })).toBe(0);
  });

  it('is rate limited like the other token endpoints', async () => {
    const limited = createTestApp({
      authRateLimits: { ...NO_AUTH_RATE_LIMITS, tokens: { perIp: { windowMs: 60_000, limit: 2 } } },
    });
    const send = () =>
      request(limited)
        .post('/api/v1/auth/admin/accept-invite')
        .set('Origin', ORIGIN)
        .send({ token: randomToken(), password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
    await send();
    await send();
    expect((await send()).status).toBe(429);
  });
});

describe('customer and staff areas stay separate', () => {
  it('staff sessions get 403 on every /account/* route', async () => {
    const owner = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPER_ADMIN });
    const id = '0123456789abcdef01234567';
    const responses = await Promise.all([
      owner.get('/api/v1/account/profile'),
      owner.patch('/api/v1/account/profile', { name: 'X' }),
      owner.get('/api/v1/account/addresses'),
      owner.post('/api/v1/account/addresses', {}),
      owner.patch(`/api/v1/account/addresses/${id}`, {}),
      owner.delete(`/api/v1/account/addresses/${id}`),
      owner.post(`/api/v1/account/addresses/${id}/default`),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('customers still reach /account/* and still get 403 on /admin/*', async () => {
    const customer = await signedInAccount(app, { accountType: 'customer' });
    expect((await customer.get('/api/v1/account/profile')).status).toBe(200);
    expect((await customer.get('/api/v1/admin/staff')).status).toBe(403);
  });

  it('staff cannot use the customer forgot-password flow (no email is sent)', async () => {
    await accountWithPassword({ email: STAFF_EMAIL, roleSlug: SYSTEM_ROLES.SUPPORT });
    const res = await browser(app).post('/api/v1/auth/forgot-password', { email: STAFF_EMAIL });
    expect(res.status).toBe(202); // enumeration-safe
    expect(await mail.inbox(STAFF_EMAIL)).toHaveLength(0);
  });
});
