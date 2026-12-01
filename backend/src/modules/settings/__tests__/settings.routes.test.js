import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { AUTH_TOKEN_TYPES, AuthToken } from '../../auth/authToken.model.js';
import { Role } from '../../roles/role.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { User } from '../../users/user.model.js';
import { Setting } from '../setting.model.js';
import { ensureDefaultSettings, isEmailVerificationRequired } from '../settings.service.js';
import {
  newAddress,
  sellableProduct,
  shippingMethod,
  signedInCustomer,
} from '../../../../tests/helpers/commerce.js';
import { setEmailVerificationRequired } from '../../../../tests/helpers/settings.js';
import { accountWithPassword, signedInAccount } from '../../../../tests/helpers/staff.js';
import {
  browser,
  createTestApp,
  ORIGIN,
  PASSWORD,
  registration,
} from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { tokenFromEmail, useTestMailer } from '../../../../tests/helpers/testMailer.js';

// Admin-controlled customer email verification (settings group `customer_accounts`).

useTestDatabase();
const mail = useTestMailer();
const app = createTestApp();

const SETTINGS = '/api/v1/admin/settings';
const EMAIL = 'ada@example.com';
let admin;
let superAdmin;

beforeEach(async () => {
  await seedSystemRoles();
  admin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ADMIN });
  superAdmin = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPER_ADMIN });
});

const turn = (as, requireEmailVerification) =>
  as.patch(SETTINGS, { customerAccounts: { requireEmailVerification } });

const register = (overrides = {}) =>
  browser(app).post('/api/v1/auth/register', registration(overrides));

const login = (client, email = EMAIL) =>
  client.post('/api/v1/auth/login', { email, password: PASSWORD });

/** An unverified customer who registered (as the API creates them) and their client. */
async function unverifiedCustomer(email = EMAIL) {
  expect((await register({ email })).status).toBe(202);
  const user = await User.findOne({ email }).lean();
  expect(user.emailVerifiedAt).toBeNull();
  return user;
}

// ---------------------------------------------------------------------------------------------

describe('default (fresh installation): verification OFF', () => {
  it('reads OFF without any settings document, and initialisation persists OFF', async () => {
    expect(await Setting.countDocuments({})).toBe(0);
    expect(await isEmailVerificationRequired()).toBe(false);
    const res = await admin.get(SETTINGS);
    expect(res.status).toBe(200);
    expect(res.body.data.settings.customerAccounts).toEqual({
      requireEmailVerification: false,
      allowGuestCheckout: true,
      updatedAt: null,
      updatedBy: null,
    });
    expect(await ensureDefaultSettings()).toEqual([
      'customer_accounts',
      'email_notifications',
      'general',
      'home_hero',
      'home_promo',
      'home_newsletter',
      'home_value_props',
      'image_optimization',
      'steadfast',
      'order_limits',
    ]);
    expect((await Setting.findOne({ key: 'customer_accounts' }).lean()).value).toEqual({
      requireEmailVerification: false,
      allowGuestCheckout: true,
    });
  });

  it('initialisation never resets an admin choice (startup, seed, migrations)', async () => {
    await ensureDefaultSettings();
    expect((await turn(admin, true)).status).toBe(200);
    expect(await ensureDefaultSettings()).toEqual([]);
    expect(await isEmailVerificationRequired()).toBe(true);
  });

  it('registration works without mandatory verification and the account can sign in at once', async () => {
    const res = await register();
    expect(res.status).toBe(202);
    expect(res.body.data).toEqual({ verificationRequired: false });
    expect(res.body.message).toMatch(/you can sign in now/);
    // No verification email: only the (optional) welcome email, which carries no token.
    const inbox = await mail.inbox(EMAIL);
    expect(inbox.map((m) => m.subject)).toEqual([expect.stringMatching(/^Welcome to /)]);
    expect(inbox[0].text).not.toMatch(/#token=/);
    const user = await User.findOne({ email: EMAIL }).lean();
    expect(user.emailVerifiedAt).toBeNull(); // not marked verified
    expect(await AuthToken.countDocuments({ user: user._id })).toBe(0);

    const client = browser(app);
    const signedIn = await login(client);
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.data.user).toMatchObject({ email: EMAIL, emailVerified: false });
    expect((await client.get('/api/v1/auth/me')).status).toBe(200);
    expect((await client.get('/api/v1/account/addresses')).status).toBe(200);
  });

  it('an unverified customer can place an order while OFF', async () => {
    const product = await sellableProduct({ variants: [{ sku: 'TEE-1', price: 2500, stock: 5 }] });
    await shippingMethod();
    const customer = await signedInCustomer(app);
    await User.updateOne({ _id: customer.userId }, { $set: { emailVerifiedAt: null } });
    await customer.post('/api/v1/cart/items', { slug: product.slug, sku: 'TEE-1', quantity: 1 });
    const order = () =>
      customer
        .post('/api/v1/orders', {
          address: newAddress(),
          shippingMethod: 'standard',
          expectedTotal: 3000,
        })
        .set('Idempotency-Key', randomUUID());
    expect((await order()).status).toBe(201);

    // ON: the same unverified customer is refused (session and checkout).
    await setEmailVerificationRequired(true);
    await customer.post('/api/v1/cart/items', { slug: product.slug, sku: 'TEE-1', quantity: 1 });
    expect((await order()).status).toBe(401);
  });

  it('existing emails get the same response (no enumeration), without a verification email', async () => {
    await accountWithPassword({ accountType: 'customer', email: EMAIL });
    const res = await register();
    expect(res.status).toBe(202);
    expect(res.body.data).toEqual({ verificationRequired: false });
    const inbox = await mail.inbox(EMAIL);
    expect(inbox).toHaveLength(1);
    expect(inbox[0].subject).not.toMatch(/confirm/i);
    expect(await User.countDocuments({ email: EMAIL })).toBe(1);
  });
});

describe('verification ON', () => {
  beforeEach(async () => {
    expect((await turn(admin, true)).status).toBe(200);
  });

  it('registration sends the existing single-use, time-limited verification link', async () => {
    const res = await register();
    expect(res.body.data).toEqual({ verificationRequired: true });
    const [message] = await mail.inbox(EMAIL);
    const token = tokenFromEmail(message);
    const stored = await AuthToken.findOne({ type: AUTH_TOKEN_TYPES.EMAIL_VERIFICATION }).lean();
    expect(stored.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(stored.tokenHash).not.toBe(token);

    const client = browser(app);
    const blocked = await login(client);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    expect((await client.post('/api/v1/auth/verify-email', { token })).status).toBe(200);
    expect((await client.post('/api/v1/auth/verify-email', { token })).status).toBe(400);
    expect((await login(client)).status).toBe(200);
  });

  it('resend stays available for unverified customers', async () => {
    await register();
    await mail.clear();
    const res = await browser(app).post('/api/v1/auth/resend-verification', { email: EMAIL });
    expect(res.status).toBe(202);
    expect(await mail.inbox(EMAIL)).toHaveLength(1);
  });
});

describe('switching the setting', () => {
  it('OFF → ON → OFF: unverified customers follow the current value; nothing is marked verified', async () => {
    await unverifiedCustomer();
    const client = browser(app);
    expect((await login(client)).status).toBe(200); // OFF: signed in, unverified

    expect((await turn(admin, true)).status).toBe(200);
    // Takes effect at once, without a restart: the existing session stops working...
    expect((await client.get('/api/v1/auth/me')).status).toBe(401);
    expect((await client.post('/api/v1/auth/refresh')).status).toBe(401);
    // ...and a new sign-in asks for verification.
    expect((await login(browser(app))).body.error.code).toBe('EMAIL_NOT_VERIFIED');

    expect((await turn(admin, false)).status).toBe(200);
    expect((await login(browser(app))).status).toBe(200);
    expect((await User.findOne({ email: EMAIL }).lean()).emailVerifiedAt).toBeNull();
  });

  it('verified customers are unaffected by either value', async () => {
    const customer = await signedInCustomer(app);
    for (const value of [true, false, true]) {
      expect((await turn(admin, value)).status).toBe(200);
      expect((await customer.get('/api/v1/account/addresses')).status).toBe(200);
    }
  });

  it('staff are never affected, even with an unverified email', async () => {
    expect((await turn(admin, true)).status).toBe(200);
    const staff = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    await User.updateOne({ _id: staff.userId }, { $set: { emailVerifiedAt: null } });
    expect((await staff.get('/api/v1/admin/orders')).status).toBe(200);

    const email = 'grace@example.com';
    const id = await accountWithPassword({ email, roleSlug: SYSTEM_ROLES.SUPPORT });
    await User.updateOne({ _id: id }, { $set: { emailVerifiedAt: null } });
    const res = await browser(app).post('/api/v1/auth/admin/login', { email, password: PASSWORD });
    expect(res.status).toBe(200);
  });

  it('staff invitations still verify the email and activate the account', async () => {
    expect((await turn(admin, false)).status).toBe(200);
    const role = await Role.findOne({ slug: SYSTEM_ROLES.SUPPORT });
    const invited = await superAdmin.post('/api/v1/admin/staff', {
      name: 'New Staff',
      email: 'new.staff@example.com',
      roleId: role.id,
    });
    expect(invited.status).toBe(201);
    const token = tokenFromEmail((await mail.inbox('new.staff@example.com'))[0]);
    const accepted = await request(app)
      .post('/api/v1/auth/admin/accept-invite')
      .set('Origin', ORIGIN)
      .send({
        token,
        password: 'a brand new passphrase',
        confirmPassword: 'a brand new passphrase',
      });
    expect(accepted.status).toBe(200);
    const staff = await User.findOne({ email: 'new.staff@example.com' }).lean();
    expect(staff).toMatchObject({ status: 'active' });
    expect(staff.emailVerifiedAt).toBeInstanceOf(Date);
  });
});

describe('GET / PATCH /admin/settings', () => {
  it('admins and super admins read and update; the value persists and is returned', async () => {
    const res = await turn(admin, true);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data.settings.customerAccounts).toMatchObject({
      requireEmailVerification: true,
      updatedBy: { id: admin.userId.toString() },
    });
    const read = await superAdmin.get(SETTINGS);
    expect(read.body.data.settings.customerAccounts.requireEmailVerification).toBe(true);
    expect((await turn(superAdmin, false)).body.data.settings.customerAccounts).toMatchObject({
      requireEmailVerification: false,
    });
    expect(await isEmailVerificationRequired()).toBe(false);
  });

  it('other staff, customers and guests are refused; nothing changes', async () => {
    for (const slug of [
      SYSTEM_ROLES.ORDER_MANAGER,
      SYSTEM_ROLES.SUPPORT,
      SYSTEM_ROLES.CATALOG_MANAGER,
    ]) {
      const staff = await signedInAccount(app, { roleSlug: slug });
      expect((await staff.get(SETTINGS)).status).toBe(403);
      expect((await turn(staff, true)).status).toBe(403);
    }
    const customer = await signedInCustomer(app);
    expect((await customer.get(SETTINGS)).status).toBe(403);
    expect((await turn(customer, true)).status).toBe(403);
    expect((await request(app).get(SETTINGS)).status).toBe(401);
    expect(await isEmailVerificationRequired()).toBe(false);
  });

  it('a custom role with settings:read only can read but not update', async () => {
    const role = await Role.create({
      name: 'Settings viewer',
      slug: 'settings_viewer',
      permissions: ['settings:read'],
    });
    const viewer = await signedInAccount(app, { roleId: role._id });
    expect((await viewer.get(SETTINGS)).status).toBe(200);
    expect((await turn(viewer, true)).status).toBe(403);
  });

  it('rejects invalid values, unknown fields and unknown groups (no mass assignment)', async () => {
    for (const body of [
      { customerAccounts: { requireEmailVerification: 'yes' } },
      { customerAccounts: { requireEmailVerification: 1 } },
      { customerAccounts: { requireEmailVerification: true, isAdmin: true } },
      { customerAccounts: {} },
      { general: { storeName: 'x' } },
      { requireEmailVerification: true },
      {},
    ]) {
      const res = await admin.patch(SETTINGS, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await Setting.countDocuments({})).toBe(0);
  });

  it('audits each change (setting, before, after, actor, time); saving the same value is not audited', async () => {
    await turn(admin, true);
    await turn(admin, true);
    await turn(superAdmin, false);
    const entries = await AuditLog.find({ action: 'settings.updated' }).sort({ _id: 1 }).lean();
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      actor: admin.userId,
      actorType: 'staff',
      targetType: 'setting',
      outcome: 'success',
      metadata: {
        key: 'customer_accounts',
        setting: 'requireEmailVerification',
        before: false,
        after: true,
      },
    });
    expect(entries[0].createdAt).toBeInstanceOf(Date);
    expect(entries[1]).toMatchObject({
      actor: superAdmin.userId,
      metadata: { before: true, after: false },
    });
  });
});
