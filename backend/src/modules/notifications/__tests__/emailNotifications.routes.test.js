import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS } from '@shop/shared/constants/audit';
import { DEFAULT_EMAIL_NOTIFICATIONS } from '@shop/shared/constants/emailNotifications';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { SETTING_KEYS } from '@shop/shared/constants/settings';
import { flushPendingEmails } from '../../../integrations/email/index.js';
import { AuditLog } from '../../audit/auditLog.model.js';
import { Order } from '../../orders/order.model.js';
import { Role } from '../../roles/role.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Setting } from '../../settings/setting.model.js';
import { ensureDefaultSettings } from '../../settings/settings.service.js';
import { User } from '../../users/user.model.js';
import { sendWelcomeEmail } from '../notifications.service.js';
import { ORIGIN, createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { useTestMailer, tokenFromEmail } from '../../../../tests/helpers/testMailer.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { setEmailVerificationRequired } from '../../../../tests/helpers/settings.js';
import {
  newAddress,
  sellableProduct,
  shippingMethod,
  signedInCustomer,
} from '../../../../tests/helpers/commerce.js';

// Settings → Email notifications (Super Admin only) and the emails it controls: welcome,
// staff invitation, order placed, order delivered. Security emails stay mandatory. Every
// email goes to the fake Resend client (tests/helpers/testMailer.js); nothing is really sent.

useTestDatabase();
const mail = useTestMailer();
const app = createTestApp();
const SETTINGS = '/api/v1/admin/settings';
const SWITCHES = `${SETTINGS}/email-notifications`;
const EMAIL = 'ada@example.com';
const PASSWORD = 'correct horse battery staple';

const staff = (roleSlug) => signedInAccount(app, { roleSlug });
const owner = () => staff(SYSTEM_ROLES.SUPER_ADMIN);
const anonymous = (path, body) => request(app).post(path).set('Origin', ORIGIN).send(body);

const register = (email = EMAIL) =>
  anonymous('/api/v1/auth/register', {
    name: 'Ada Lovelace',
    email,
    password: PASSWORD,
    confirmPassword: PASSWORD,
    acceptTerms: true,
  });

async function switchOff(field) {
  const res = await (await owner()).patch(SWITCHES, { [field]: false });
  expect(res.status).toBe(200);
}

const subjects = async (to) => (await mail.inbox(to)).map((m) => m.subject);

beforeEach(async () => {
  await seedSystemRoles();
});

describe('reading the email notification settings', () => {
  it('every optional email is ON by default; delivery status shows no secret', async () => {
    const reader = await staff(SYSTEM_ROLES.ADMIN);
    const res = await reader.get(SETTINGS);
    expect(res.status).toBe(200);
    expect(res.body.data.settings.emailNotifications).toEqual({
      ...DEFAULT_EMAIL_NOTIFICATIONS,
      updatedAt: null,
      updatedBy: null,
    });
    expect(res.body.data.settings.emailDelivery).toEqual({ provider: 'resend', configured: true });
    expect(JSON.stringify(res.body)).not.toMatch(/\bre_[A-Za-z0-9]|api_?key|EMAIL_FROM|@/i);
  });

  it('staff without settings:read cannot read them', async () => {
    const res = await (await staff(SYSTEM_ROLES.SUPPORT)).get(SETTINGS);
    expect(res.status).toBe(403);
  });
});

describe('changing the email notification settings', () => {
  it('the Super Admin switches an email off; it persists and is audited per switch', async () => {
    const superAdmin = await owner();
    const res = await superAdmin.patch(SWITCHES, { orderPlaced: false, welcome: false });
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Email notifications saved');
    expect(res.body.data.settings.emailNotifications).toMatchObject({
      welcome: false,
      staffInvitation: true,
      orderPlaced: false,
      orderDelivered: true,
      updatedBy: { id: superAdmin.userId.toString() },
    });

    // Persisted: a restart (defaults initialisation) keeps the saved value.
    expect(await ensureDefaultSettings()).not.toContain(SETTING_KEYS.EMAIL_NOTIFICATIONS);
    const stored = await Setting.findOne({ key: SETTING_KEYS.EMAIL_NOTIFICATIONS }).lean();
    expect(stored.value).toEqual({
      ...DEFAULT_EMAIL_NOTIFICATIONS,
      orderPlaced: false,
      welcome: false,
    });
    expect((await superAdmin.get(SETTINGS)).body.data.settings.emailNotifications.orderPlaced).toBe(
      false,
    );

    const entries = await AuditLog.find({ action: AUDIT_ACTIONS.SETTINGS_UPDATED })
      .sort({ 'metadata.setting': 1 })
      .lean();
    expect(entries.map((e) => e.metadata)).toEqual([
      { key: 'email_notifications', setting: 'orderPlaced', before: true, after: false },
      { key: 'email_notifications', setting: 'welcome', before: true, after: false },
    ]);
    expect(entries.every((e) => e.actor.toString() === superAdmin.userId.toString())).toBe(true);

    // Saving the current value changes nothing and is not audited.
    expect((await superAdmin.patch(SWITCHES, { welcome: false })).status).toBe(200);
    expect(await AuditLog.countDocuments({ action: AUDIT_ACTIONS.SETTINGS_UPDATED })).toBe(2);
  });

  it('only the Super Admin may change them (Admin and every other role get 403)', async () => {
    for (const slug of Object.values(SYSTEM_ROLES).filter((s) => s !== SYSTEM_ROLES.SUPER_ADMIN)) {
      const res = await (await staff(slug)).patch(SWITCHES, { welcome: false });
      expect([slug, res.status, res.body.error.code]).toEqual([slug, 403, 'FORBIDDEN']);
    }
    // A custom role whose document lists the reserved permission still cannot.
    const forged = await Role.collection.insertOne({
      name: 'Forged',
      slug: 'forged',
      isSystem: false,
      permissions: [P.SETTINGS_READ, P.SETTINGS_UPDATE, P.EMAIL_NOTIFICATIONS_MANAGE],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const custom = await signedInAccount(app, { roleId: forged.insertedId });
    expect((await custom.patch(SWITCHES, { welcome: false })).status).toBe(403);

    const customer = await signedInCustomer(app);
    expect((await customer.patch(SWITCHES, { welcome: false })).status).toBe(403);
    expect(
      (await request(app).patch(SWITCHES).set('Origin', ORIGIN).send({ welcome: false })).status,
    ).toBe(401);
    expect(await Setting.countDocuments({ key: SETTING_KEYS.EMAIL_NOTIFICATIONS })).toBe(0);
    // The refusal of a staff member is recorded.
    expect(
      await AuditLog.countDocuments({ action: AUDIT_ACTIONS.ACCESS_PERMISSION_DENIED }),
    ).toBeGreaterThan(0);
  });

  it('the Admin cannot use the general settings endpoint to change them either', async () => {
    const admin = await staff(SYSTEM_ROLES.ADMIN);
    const res = await admin.patch(SETTINGS, { emailNotifications: { welcome: false } });
    expect(res.status).toBe(400);
    expect(await Setting.countDocuments({ key: SETTING_KEYS.EMAIL_NOTIFICATIONS })).toBe(0);
  });

  it('mandatory security emails have no switch: naming one is refused', async () => {
    const superAdmin = await owner();
    for (const body of [
      { emailVerification: false },
      { passwordReset: false },
      { passwordResetConfirmation: false },
      { welcome: false, passwordReset: false },
      {},
      { welcome: 'no' },
    ]) {
      const res = await superAdmin.patch(SWITCHES, body);
      expect([JSON.stringify(body), res.status, res.body.error.code]).toEqual([
        JSON.stringify(body),
        400,
        'VALIDATION_ERROR',
      ]);
    }
    expect(await Setting.countDocuments({ key: SETTING_KEYS.EMAIL_NOTIFICATIONS })).toBe(0);
  });
});

describe('welcome email', () => {
  it('is sent when a usable account is created, and not when switched off', async () => {
    expect((await register()).status).toBe(202);
    const [welcome] = await mail.inbox(EMAIL);
    expect(welcome.subject).toMatch(/^Welcome to /);
    expect(welcome.text).not.toMatch(/#token=/);
    expect(welcome.html).toContain('name="viewport"');

    await switchOff('welcome');
    await mail.clear();
    expect((await register('grace@example.com')).status).toBe(202);
    expect(await mail.inbox('grace@example.com')).toEqual([]);
  });

  it('waits for verification while it is required, and is sent once', async () => {
    await setEmailVerificationRequired(true);
    await register();
    const [verify] = await mail.inbox(EMAIL);
    expect(verify.subject).toMatch(/Confirm your email/);
    await mail.clear();

    const token = tokenFromEmail(verify);
    expect((await anonymous('/api/v1/auth/verify-email', { token })).status).toBe(200);
    expect(await subjects(EMAIL)).toEqual([expect.stringMatching(/^Welcome to /)]);

    // Another attempt for the same account sends nothing (claimed once).
    await mail.clear();
    sendWelcomeEmail(await User.findOne({ email: EMAIL }).lean());
    expect(await mail.inbox(EMAIL)).toEqual([]);
  });

  it('a Resend failure never fails registration', async () => {
    mail.failNext({ name: 'rate_limit_exceeded', message: 'Too many requests', statusCode: 429 });
    const res = await register();
    expect(res.status).toBe(202);
    await flushPendingEmails();
    expect(await User.countDocuments({ email: EMAIL })).toBe(1);
  });
});

describe('mandatory security emails', () => {
  it('are sent even when every optional email is switched off', async () => {
    const superAdmin = await owner();
    expect(
      (
        await superAdmin.patch(SWITCHES, {
          welcome: false,
          staffInvitation: false,
          orderPlaced: false,
          orderDelivered: false,
        })
      ).status,
    ).toBe(200);

    await setEmailVerificationRequired(true);
    await register();
    const [verify] = await mail.inbox(EMAIL);
    expect(verify.subject).toMatch(/Confirm your email/);
    await anonymous('/api/v1/auth/verify-email', { token: tokenFromEmail(verify) });
    await mail.clear();

    expect((await anonymous('/api/v1/auth/forgot-password', { email: EMAIL })).status).toBe(202);
    const [reset] = await mail.inbox(EMAIL);
    expect(reset.subject).toMatch(/Reset your/);
    await mail.clear();

    const newPassword = 'a brand new passphrase 2';
    const res = await anonymous('/api/v1/auth/reset-password', {
      token: tokenFromEmail(reset),
      password: newPassword,
      confirmPassword: newPassword,
    });
    expect(res.status).toBe(200);
    const [confirmation] = await mail.inbox(EMAIL);
    expect(confirmation.subject).toMatch(/password was changed/);
    expect(confirmation.text).not.toMatch(/#token=/);
    expect(confirmation.text).not.toContain(newPassword);
  });
});

describe('staff invitation email', () => {
  const invite = (as, roleId, email = 'new.staff@example.com') =>
    as.post('/api/v1/admin/staff', { name: 'New Staff', email, roleId });

  it('is sent while ON; while OFF, inviting is refused and nothing is created', async () => {
    const superAdmin = await owner();
    const role = await Role.findOne({ slug: SYSTEM_ROLES.SUPPORT });

    const sent = await invite(superAdmin, role.id);
    expect(sent.status).toBe(201);
    const [message] = await mail.inbox('new.staff@example.com');
    expect(message.subject).toMatch(/invited/);
    expect(message.text).toMatch(/accept-invite#token=/);

    await switchOff('staffInvitation');
    await mail.clear();
    const refused = await invite(superAdmin, role.id, 'second@example.com');
    expect([refused.status, refused.body.error.code]).toEqual([409, 'EMAIL_NOTIFICATION_DISABLED']);
    expect(await User.countDocuments({ email: 'second@example.com' })).toBe(0);
    const resend = await superAdmin.post(
      `/api/v1/admin/staff/${sent.body.data.staff.id}/resend-invite`,
    );
    expect([resend.status, resend.body.error.code]).toEqual([409, 'EMAIL_NOTIFICATION_DISABLED']);
    expect(mail.sent).toEqual([]);
  });
});

describe('order emails', () => {
  let customer;
  let manager;
  let tee;
  let customerEmail;

  beforeEach(async () => {
    customer = await signedInCustomer(app);
    customerEmail = (await User.findById(customer.userId).lean()).email;
    manager = await staff(SYSTEM_ROLES.ORDER_MANAGER);
    tee = await sellableProduct({
      name: 'Organic Tee',
      variants: [{ sku: 'TEE-1', price: 250000, stock: 5 }],
    });
    await shippingMethod({ fee: 6000 });
  });

  async function placeOrder(key = randomUUID()) {
    await customer.post('/api/v1/cart/items', { slug: tee.slug, sku: 'TEE-1', quantity: 2 });
    const res = await customer
      .post('/api/v1/orders', {
        address: newAddress(),
        shippingMethod: 'standard',
        expectedTotal: 2 * 250000 + 6000,
      })
      .set('Idempotency-Key', key);
    expect(res.status).toBe(201);
    return res.body.data.order;
  }

  const idOf = async (orderNumber) => (await Order.findOne({ orderNumber }))._id.toString();
  const setStatus = (id, status) => manager.post(`/api/v1/admin/orders/${id}/status`, { status });

  async function deliver(id) {
    for (const status of ['confirmed', 'processing', 'shipped', 'delivered']) {
      expect((await setStatus(id, status)).status).toBe(200);
    }
  }

  it('order placed: one confirmation with the order from the database, in taka', async () => {
    const order = await placeOrder();
    const [message] = await mail.inbox(customerEmail);
    expect(message.subject).toBe(`Order ${order.orderNumber} confirmed`);
    expect(message.idempotencyKey).toBe(`order-placed/${await idOf(order.orderNumber)}`);
    for (const text of [
      order.orderNumber,
      'Organic Tee',
      '2 × ৳2,500',
      'Subtotal: ৳5,000',
      'Delivery (Standard delivery): ৳60',
      'Total: ৳5,060',
      'Payment method: Cash on delivery',
      'Payment status: Pay on delivery',
      `/account/orders/${order.orderNumber}`,
    ]) {
      expect(message.text).toContain(text);
    }
    expect(message.html).toContain('৳5,060');
    // No delivery address or phone in the email.
    expect(message.text).not.toContain(newAddress().line1);
    expect(message.text).not.toContain(newAddress().phone);
  });

  it('order placed: a replayed request (same Idempotency-Key) sends nothing new', async () => {
    const key = randomUUID();
    await placeOrder(key);
    await mail.clear();
    const replay = await customer
      .post('/api/v1/orders', {
        address: newAddress(),
        shippingMethod: 'standard',
        expectedTotal: 2 * 250000 + 6000,
      })
      .set('Idempotency-Key', key);
    expect(replay.status).toBe(200);
    expect(await mail.inbox(customerEmail)).toEqual([]);
  });

  it('order placed: not sent when switched off; a Resend failure never fails the order', async () => {
    await switchOff('orderPlaced');
    await placeOrder();
    expect(await mail.inbox(customerEmail)).toEqual([]);

    const superAdmin = await owner();
    await superAdmin.patch(SWITCHES, { orderPlaced: true });
    mail.throwNext(new Error('socket hang up'));
    const order = await placeOrder();
    expect(order.status).toBe('pending');
    expect(await mail.inbox(customerEmail)).toEqual([]);
  });

  it('order delivered: sent once, only on the transition into delivered', async () => {
    const order = await placeOrder();
    const id = await idOf(order.orderNumber);
    await mail.clear();

    for (const status of ['confirmed', 'processing', 'shipped']) {
      expect((await setStatus(id, status)).status).toBe(200);
      expect(await mail.inbox(customerEmail)).toEqual([]);
    }
    expect((await setStatus(id, 'delivered')).status).toBe(200);
    const [message] = await mail.inbox(customerEmail);
    expect(message.subject).toBe(`Order ${order.orderNumber} delivered`);
    expect(message.idempotencyKey).toBe(`order-delivered/${id}`);
    expect(message.text).toContain(`/account/orders/${order.orderNumber}`);

    // Repeating the update is refused and sends nothing more.
    await mail.clear();
    const again = await setStatus(id, 'delivered');
    expect([again.status, again.body.error.code]).toEqual([409, 'INVALID_STATUS_TRANSITION']);
    expect(await mail.inbox(customerEmail)).toEqual([]);
  });

  it('order delivered: not sent when switched off; a failure never fails the status change', async () => {
    await switchOff('orderDelivered');
    const first = await placeOrder();
    await deliver(await idOf(first.orderNumber));
    expect(await subjects(customerEmail)).toEqual([`Order ${first.orderNumber} confirmed`]);

    await (await owner()).patch(SWITCHES, { orderDelivered: true });
    const second = await placeOrder();
    const id = await idOf(second.orderNumber);
    for (const status of ['confirmed', 'processing', 'shipped']) await setStatus(id, status);
    await mail.clear();
    mail.failNext({ name: 'application_error', message: 'Something went wrong', statusCode: 500 });
    const res = await setStatus(id, 'delivered');
    expect(res.status).toBe(200);
    expect(res.body.data.order.status).toBe('delivered');
    expect(await mail.inbox(customerEmail)).toEqual([]);
  });

  it('guest orders: emailed only when the guest gave an address, with the tracking page link', async () => {
    const guestBody = (extra) => ({
      items: [{ slug: tee.slug, sku: 'TEE-1', quantity: 1 }],
      address: newAddress({ fullName: 'Rahim Uddin', phone: '+880 1712-345678' }),
      shippingMethod: 'standard',
      expectedTotal: 250000 + 6000,
      ...extra,
    });

    const withEmail = await request(app)
      .post('/api/v1/orders/guest')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', randomUUID())
      .send(guestBody({ email: 'rahim@example.com' }));
    expect(withEmail.status).toBe(201);
    const [message] = await mail.inbox('rahim@example.com');
    expect(message.text).toContain('/orders/track');
    // The private order key is never emailed.
    expect(message.text).not.toContain(withEmail.body.data.guestKey);
    expect(message.text).not.toContain('#key=');

    await mail.clear();
    const withoutEmail = await request(app)
      .post('/api/v1/orders/guest')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', randomUUID())
      .send(guestBody());
    expect(withoutEmail.status).toBe(201);
    await flushPendingEmails();
    expect(mail.sent).toEqual([]);
  });
});
