import { SignJWT } from 'jose';
import mongoose from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../../config/env.js';
import { hashToken } from '../../../lib/tokens.js';
import { User } from '../../users/user.model.js';
import { AUTH_TOKEN_TYPES, AuthToken } from '../authToken.model.js';
import { Session } from '../session.model.js';
import {
  browser,
  createTestApp,
  ORIGIN,
  parseSetCookies,
  PASSWORD,
  registration,
} from '../../../../tests/helpers/testClient.js';
import { setEmailVerificationRequired } from '../../../../tests/helpers/settings.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { tokenFromEmail, useTestMailer } from '../../../../tests/helpers/testMailer.js';

useTestDatabase();
// These tests exercise the verification flow: run them with verification required (the
// default, OFF, is covered in settings.routes.test.js).
beforeEach(() => setEmailVerificationRequired(true));
const mail = useTestMailer();
const app = createTestApp();

const EMAIL = 'ada@example.com';
const NEW_PASSWORD = 'a brand new passphrase';

async function registerUser(client, overrides = {}) {
  const res = await client.post('/api/v1/auth/register', registration(overrides));
  expect(res.status).toBe(202);
  return res;
}

async function verificationToken(email = EMAIL) {
  const [message] = (await mail.inbox(email)).filter((m) => /confirm/i.test(m.subject));
  return tokenFromEmail(message);
}

/** Registered, verified, and signed in. */
async function signedInCustomer(overrides = {}) {
  const client = browser(app);
  await registerUser(client, overrides);
  await client.post('/api/v1/auth/verify-email', {
    token: await verificationToken(overrides.email ?? EMAIL),
  });
  await mail.clear();
  const res = await client.post('/api/v1/auth/login', {
    email: overrides.email ?? EMAIL,
    password: overrides.password ?? PASSWORD,
  });
  expect(res.status).toBe(200);
  return { client, cookies: parseSetCookies(res) };
}

const withoutRequestId = ({ requestId, ...body }) => body; // eslint-disable-line no-unused-vars

describe('POST /auth/register', () => {
  it('creates an unverified customer with an argon2id hash and emails a verification link', async () => {
    const res = await registerUser(browser(app), { email: '  Ada@Example.COM ' });
    expect(res.body).toMatchObject({ success: true, data: { verificationRequired: true } });

    const user = await User.findOne({ email: EMAIL }).select('+passwordHash');
    expect(user).toMatchObject({ name: 'Ada Lovelace', accountType: 'customer', status: 'active' });
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.acceptedTermsAt).toBeInstanceOf(Date);
    expect(user.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(user.passwordHash).not.toContain(PASSWORD);

    const [message] = await mail.inbox(EMAIL);
    expect(message.subject).toMatch(/confirm your email/i);
    expect(message.from).toBe(env.EMAIL_FROM);
    expect(message.text).toContain(`${env.CLIENT_URL}/verify-email#token=`);
    expect(message.text).toMatch(/expires in 24 hours/);
    expect(message.html).toContain('Confirm email address');

    // Only the SHA-256 of the emailed token is stored.
    const token = tokenFromEmail(message);
    const stored = await AuthToken.findOne({ user: user._id });
    expect(stored.tokenHash).toBe(hashToken(token));
    expect(stored.tokenHash).not.toBe(token);
    expect(JSON.stringify(res.body)).not.toContain(token);
  });

  it('is enumeration-safe: a duplicate email gets the same response and creates no account', async () => {
    const first = await registerUser(browser(app));
    await browser(app).post('/api/v1/auth/verify-email', { token: await verificationToken() });
    await mail.clear();

    const second = await registerUser(browser(app), {
      name: 'Someone Else',
      password: 'other passphrase 1',
      confirmPassword: 'other passphrase 1',
    });
    expect(withoutRequestId(second.body)).toEqual(withoutRequestId(first.body));
    expect(await User.countDocuments()).toBe(1);
    expect((await User.findOne()).name).toBe('Ada Lovelace');

    const [notice] = await mail.inbox(EMAIL);
    expect(notice.subject).toMatch(/tried to create/i);
    expect(notice.text).not.toMatch(/#token=/);
  });

  it('re-sends a fresh verification link when the existing account is still unverified', async () => {
    await registerUser(browser(app));
    const oldToken = await verificationToken();
    await mail.clear();
    await registerUser(browser(app));
    const newToken = await verificationToken();
    expect(newToken).not.toBe(oldToken);
    const old = await browser(app).post('/api/v1/auth/verify-email', { token: oldToken });
    expect(old.body.error.code).toBe('LINK_INVALID');
  });

  it('rejects invalid input with field-level details and never creates the account', async () => {
    const res = await browser(app).post('/api/v1/auth/register', {
      name: '',
      email: 'not-an-email',
      password: 'short',
      confirmPassword: 'different',
      acceptTerms: false,
      role: 'admin',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = res.body.error.details.map((d) => d.path);
    expect(paths).toEqual(
      expect.arrayContaining(['body.name', 'body.email', 'body.password', 'body.acceptTerms']),
    );
    expect(paths.some((p) => p.startsWith('body') && /role|^body$/.test(p))).toBe(true);
    expect(await User.countDocuments()).toBe(0);
  });

  it('rejects mismatched confirmation and common passwords', async () => {
    const mismatch = await browser(app).post(
      '/api/v1/auth/register',
      registration({ confirmPassword: 'something else entirely' }),
    );
    expect(mismatch.body.error.details).toEqual([
      { path: 'body.confirmPassword', message: 'Passwords do not match' },
    ]);
    const common = await browser(app).post(
      '/api/v1/auth/register',
      registration({ password: 'Password123', confirmPassword: 'Password123' }),
    );
    expect(common.body.error.details[0]).toMatchObject({ path: 'body.password' });
  });

  it('fails clearly (503) and creates nothing when email delivery is not configured', async () => {
    mail.disable();
    try {
      const res = await browser(app).post('/api/v1/auth/register', registration());
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('EMAIL_NOT_CONFIGURED');
      expect(await User.countDocuments()).toBe(0);
    } finally {
      mail.enable();
    }
  });
});

describe('POST /auth/login', () => {
  it('sets httpOnly, SameSite=Strict cookies and returns only safe user fields', async () => {
    const { cookies } = await signedInCustomer();
    const access = cookies[env.ACCESS_COOKIE_NAME];
    const refresh = cookies[env.REFRESH_COOKIE_NAME];
    expect(access.attributes).toEqual(
      expect.arrayContaining(['httponly', 'samesite=strict', 'path=/api']),
    );
    expect(access.attributes.some((a) => a.startsWith('max-age=900'))).toBe(true);
    expect(refresh.attributes).toEqual(
      expect.arrayContaining(['httponly', 'samesite=strict', 'path=/api/v1/auth']),
    );
    // Without "remember me" the refresh cookie is a browser-session cookie.
    expect(refresh.attributes.some((a) => a.startsWith('max-age') || a.startsWith('expires'))).toBe(
      false,
    );
  });

  it('returns the user without secrets and the cookie authenticates /auth/me', async () => {
    const client = browser(app);
    await registerUser(client);
    await client.post('/api/v1/auth/verify-email', { token: await verificationToken() });
    const res = await client.post('/api/v1/auth/login', { email: EMAIL, password: PASSWORD });
    expect(res.body.data.user).toEqual({
      id: expect.any(String),
      name: 'Ada Lovelace',
      email: EMAIL,
      phone: null,
      accountType: 'customer',
      emailVerified: true,
      marketingOptIn: false,
      createdAt: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|accessToken|refreshToken/);

    const me = await client.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe(EMAIL);
  });

  it('"remember me" makes the refresh cookie persistent', async () => {
    const client = browser(app);
    await registerUser(client);
    await client.post('/api/v1/auth/verify-email', { token: await verificationToken() });
    const res = await client.post('/api/v1/auth/login', {
      email: EMAIL,
      password: PASSWORD,
      rememberMe: true,
    });
    const refresh = parseSetCookies(res)[env.REFRESH_COOKIE_NAME];
    expect(refresh.attributes).toContain(`max-age=${30 * 24 * 60 * 60}`);
  });

  it('gives the same answer for an unknown email and a wrong password', async () => {
    await signedInCustomer();
    const wrong = await browser(app).post('/api/v1/auth/login', {
      email: EMAIL,
      password: 'wrong password!',
    });
    const unknown = await browser(app).post('/api/v1/auth/login', {
      email: 'nobody@example.com',
      password: 'wrong password!',
    });
    expect(wrong.status).toBe(401);
    expect(withoutRequestId(wrong.body)).toEqual(withoutRequestId(unknown.body));
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(wrong.headers['set-cookie']).toBeUndefined();
  });

  it('asks unverified customers to verify (only after a correct password)', async () => {
    await registerUser(browser(app));
    const res = await browser(app).post('/api/v1/auth/login', { email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    const wrong = await browser(app).post('/api/v1/auth/login', {
      email: EMAIL,
      password: 'wrong password!',
    });
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('blocks suspended accounts', async () => {
    await signedInCustomer();
    await User.updateOne({ email: EMAIL }, { status: 'suspended' });
    const res = await browser(app).post('/api/v1/auth/login', { email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('locks the account after 10 failed attempts', async () => {
    await signedInCustomer();
    for (let i = 0; i < 10; i += 1) {
      await browser(app).post('/api/v1/auth/login', { email: EMAIL, password: `wrong ${i} pass` });
    }
    const res = await browser(app).post('/api/v1/auth/login', { email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(423);
    expect(res.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('is rate limited per IP + email', async () => {
    const limited = createTestApp({
      authRateLimits: {
        login: {
          perIp: { windowMs: 60_000, limit: 100 },
          perIpEmail: { windowMs: 60_000, limit: 2 },
        },
        emailing: {
          perIp: { windowMs: 60_000, limit: 100 },
          perEmail: { windowMs: 60_000, limit: 100 },
        },
        tokens: { perIp: { windowMs: 60_000, limit: 100 } },
      },
    });
    const attempt = (email) =>
      browser(limited).post('/api/v1/auth/login', { email, password: 'whatever pass' });
    expect((await attempt('a@example.com')).status).toBe(401);
    expect((await attempt('a@example.com')).status).toBe(401);
    const blocked = await attempt('a@example.com');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect((await attempt('b@example.com')).status).toBe(401); // other emails unaffected
  });

  it('rate limits email-sending endpoints per email', async () => {
    const limited = createTestApp({
      authRateLimits: {
        login: {
          perIp: { windowMs: 60_000, limit: 100 },
          perIpEmail: { windowMs: 60_000, limit: 100 },
        },
        emailing: {
          perIp: { windowMs: 60_000, limit: 100 },
          perEmail: { windowMs: 60_000, limit: 2 },
        },
        tokens: { perIp: { windowMs: 60_000, limit: 100 } },
      },
    });
    const forgot = () =>
      browser(limited).post('/api/v1/auth/forgot-password', { email: 'x@example.com' });
    expect((await forgot()).status).toBe(202);
    expect((await forgot()).status).toBe(202);
    expect((await forgot()).status).toBe(429);
  });
});

describe('protected endpoints', () => {
  it('reject requests without a session (401 UNAUTHENTICATED)', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('reject tampered and expired access tokens', async () => {
    const { cookies } = await signedInCustomer();
    const access = cookies[env.ACCESS_COOKIE_NAME].value;
    const tampered = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `${env.ACCESS_COOKIE_NAME}=${access.slice(0, -2)}xx`);
    expect(tampered.body.error.code).toBe('INVALID_TOKEN');

    const session = await Session.findOne();
    const user = await User.findOne();
    const expired = await new SignJWT({ type: 'access', sid: session.id, acct: 'customer' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer(env.JWT_ISSUER)
      .setAudience(env.JWT_AUDIENCE)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(new TextEncoder().encode(env.JWT_ACCESS_SECRET));
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `${env.ACCESS_COOKIE_NAME}=${expired}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('reject an access token signed with another secret or algorithm', async () => {
    const forged = await new SignJWT({ type: 'access', sid: 'x', acct: 'customer' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('507f1f77bcf86cd799439011')
      .setIssuer(env.JWT_ISSUER)
      .setAudience(env.JWT_AUDIENCE)
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode('attacker-secret-attacker-secret-1234'));
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `${env.ACCESS_COOKIE_NAME}=${forged}`);
    expect(res.body.error.code).toBe('INVALID_TOKEN');

    const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(
      JSON.stringify({ sub: '507f1f77bcf86cd799439011', type: 'access', sid: 'x' }),
    ).toString('base64url')}.`;
    const none = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `${env.ACCESS_COOKIE_NAME}=${unsigned}`);
    expect(none.body.error.code).toBe('INVALID_TOKEN');
  });
});

describe('POST /auth/refresh', () => {
  it('rotates the refresh token and issues a new access token', async () => {
    const { client, cookies } = await signedInCustomer();
    const res = await client.post('/api/v1/auth/refresh');
    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe(EMAIL);
    const rotated = parseSetCookies(res);
    expect(rotated[env.REFRESH_COOKIE_NAME].value).not.toBe(cookies[env.REFRESH_COOKIE_NAME].value);
    expect(rotated[env.ACCESS_COOKIE_NAME].value).not.toBe(cookies[env.ACCESS_COOKIE_NAME].value);
    expect((await client.get('/api/v1/auth/me')).status).toBe(200);

    const sessions = await Session.find().sort({ createdAt: 1 });
    expect(sessions).toHaveLength(2);
    expect(sessions[0].replacedBy.toString()).toBe(sessions[1].id);
    expect(sessions[0].familyId).toBe(sessions[1].familyId);
  });

  it('detects reuse of a rotated token and revokes the whole session family', async () => {
    const { client, cookies } = await signedInCustomer();
    const stolen = cookies[env.REFRESH_COOKIE_NAME].value;
    await client.post('/api/v1/auth/refresh'); // legitimate rotation
    // Outside the multi-tab grace window.
    await Session.updateMany(
      { replacedBy: mongoose.trusted({ $ne: null }) },
      { rotatedAt: new Date(Date.now() - 60_000) },
    );

    const attack = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${stolen}`);
    expect(attack.status).toBe(401);
    expect(attack.body.error.code).toBe('INVALID_TOKEN');

    // The legitimate user's newer session is revoked too.
    expect(await Session.countDocuments({ revokedAt: null })).toBe(0);
    expect((await client.get('/api/v1/auth/me')).status).toBe(401);
    expect((await client.post('/api/v1/auth/refresh')).status).toBe(401);
  });

  it('treats a near-simultaneous reuse (two tabs) as a race, not theft', async () => {
    const { client, cookies } = await signedInCustomer();
    const previous = cookies[env.REFRESH_COOKIE_NAME].value;
    await client.post('/api/v1/auth/refresh');
    const slowTab = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${previous}`);
    expect(slowTab.status).toBe(401);
    expect((await client.get('/api/v1/auth/me')).status).toBe(200);
  });

  it('fails without a refresh cookie and clears cookies on failure', async () => {
    const res = await browser(app).post('/api/v1/auth/refresh');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
    expect(Object.keys(parseSetCookies(res))).toEqual(
      expect.arrayContaining([env.ACCESS_COOKIE_NAME, env.REFRESH_COOKIE_NAME]),
    );
  });
});

describe('POST /auth/logout', () => {
  it('revokes the session, clears cookies, and the old tokens stop working', async () => {
    const { client, cookies } = await signedInCustomer();
    const res = await client.post('/api/v1/auth/logout');
    expect(res.status).toBe(204);
    const cleared = parseSetCookies(res);
    expect(cleared[env.ACCESS_COOKIE_NAME].attributes).toEqual(
      expect.arrayContaining([expect.stringMatching(/^expires=thu, 01 jan 1970/)]),
    );
    expect(await Session.countDocuments({ revokedAt: null })).toBe(0);

    // Replaying the old cookies after logout fails for both tokens.
    const oldAccess = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `${env.ACCESS_COOKIE_NAME}=${cookies[env.ACCESS_COOKIE_NAME].value}`);
    expect(oldAccess.status).toBe(401);
    const oldRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${cookies[env.REFRESH_COOKIE_NAME].value}`);
    expect(oldRefresh.status).toBe(401);
  });

  it('succeeds without a session (already signed out or expired)', async () => {
    expect((await browser(app).post('/api/v1/auth/logout')).status).toBe(204);
  });
});

describe('CSRF protection (Origin check)', () => {
  it('blocks state-changing requests from other origins', async () => {
    const { cookies } = await signedInCustomer();
    const cookieHeader = Object.entries(cookies)
      .map(([k, v]) => `${k}=${v.value}`)
      .join('; ');
    const evil = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Origin', 'https://evil.example')
      .set('Cookie', cookieHeader)
      .send({
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      });
    expect(evil.status).toBe(403);
    expect(evil.body.error.code).toBe('INVALID_ORIGIN');

    const noOrigin = await request(app).post('/api/v1/auth/logout').set('Cookie', cookieHeader);
    expect(noOrigin.status).toBe(403);

    const allowedReferer = await request(app)
      .post('/api/v1/auth/logout')
      .set('Referer', `${ORIGIN}/account`)
      .set('Cookie', cookieHeader);
    expect(allowedReferer.status).toBe(204);
  });
});

describe('email verification', () => {
  it('verifies once; the link cannot be reused', async () => {
    await registerUser(browser(app));
    const token = await verificationToken();
    const ok = await browser(app).post('/api/v1/auth/verify-email', { token });
    expect(ok.status).toBe(200);
    expect((await User.findOne()).emailVerifiedAt).toBeInstanceOf(Date);
    const again = await browser(app).post('/api/v1/auth/verify-email', { token });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('LINK_USED');
  });

  it('rejects expired and unknown tokens', async () => {
    await registerUser(browser(app));
    const token = await verificationToken();
    await AuthToken.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });
    const expired = await browser(app).post('/api/v1/auth/verify-email', { token });
    expect(expired.body.error.code).toBe('LINK_EXPIRED');
    expect((await User.findOne()).emailVerifiedAt).toBeNull();

    const unknown = await browser(app).post('/api/v1/auth/verify-email', {
      token: 'A'.repeat(43),
    });
    expect(unknown.body.error.code).toBe('LINK_INVALID');
    const malformed = await browser(app).post('/api/v1/auth/verify-email', { token: 'abc' });
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('resend: sends a new link to unverified accounts only, with the same response for all', async () => {
    await registerUser(browser(app));
    await mail.clear();
    const unverified = await browser(app).post('/api/v1/auth/resend-verification', {
      email: EMAIL,
    });
    const unknown = await browser(app).post('/api/v1/auth/resend-verification', {
      email: 'nobody@example.com',
    });
    expect(unverified.status).toBe(202);
    expect(withoutRequestId(unverified.body)).toEqual(withoutRequestId(unknown.body));
    expect(await mail.inbox(EMAIL)).toHaveLength(1);
    expect(await mail.inbox('nobody@example.com')).toHaveLength(0);
    expect(await AuthToken.countDocuments({ type: AUTH_TOKEN_TYPES.EMAIL_VERIFICATION })).toBe(1);
  });
});

describe('password reset', () => {
  async function requestReset() {
    await mail.clear();
    const res = await browser(app).post('/api/v1/auth/forgot-password', { email: EMAIL });
    const [message] = await mail.inbox(EMAIL);
    return { res, message, token: tokenFromEmail(message) };
  }

  it('forgot-password responds identically for unknown emails and never returns the token', async () => {
    await signedInCustomer();
    const { res, message, token } = await requestReset();
    const unknown = await browser(app).post('/api/v1/auth/forgot-password', {
      email: 'nobody@example.com',
    });
    expect(res.status).toBe(202);
    expect(withoutRequestId(res.body)).toEqual(withoutRequestId(unknown.body));
    expect(JSON.stringify(res.body)).not.toContain(token);
    expect(message.text).toContain(`${env.CLIENT_URL}/reset-password#token=`);
    expect(message.text).toMatch(/expires in 30 minutes/);
    expect(await mail.inbox('nobody@example.com')).toHaveLength(0);
  });

  it('resets the password, revokes every session and requires a fresh sign-in', async () => {
    const { client } = await signedInCustomer();
    const { token } = await requestReset();
    const res = await browser(app).post('/api/v1/auth/reset-password', {
      token,
      password: NEW_PASSWORD,
      confirmPassword: NEW_PASSWORD,
    });
    expect(res.status).toBe(200);
    expect((await client.get('/api/v1/auth/me')).status).toBe(401);
    expect(await Session.countDocuments({ revokedAt: null })).toBe(0);

    const oldPassword = await browser(app).post('/api/v1/auth/login', {
      email: EMAIL,
      password: PASSWORD,
    });
    expect(oldPassword.status).toBe(401);
    const newPassword = await browser(app).post('/api/v1/auth/login', {
      email: EMAIL,
      password: NEW_PASSWORD,
    });
    expect(newPassword.status).toBe(200);

    const reuse = await browser(app).post('/api/v1/auth/reset-password', {
      token,
      password: 'yet another passphrase',
      confirmPassword: 'yet another passphrase',
    });
    expect(reuse.body.error.code).toBe('LINK_USED');
  });

  it('rejects expired reset links', async () => {
    await signedInCustomer();
    const { token } = await requestReset();
    await AuthToken.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });
    const res = await browser(app).post('/api/v1/auth/reset-password', {
      token,
      password: NEW_PASSWORD,
      confirmPassword: NEW_PASSWORD,
    });
    expect(res.body.error.code).toBe('LINK_EXPIRED');
  });

  it('a newer reset request invalidates the previous link', async () => {
    await signedInCustomer();
    const first = await requestReset();
    await requestReset();
    const res = await browser(app).post('/api/v1/auth/reset-password', {
      token: first.token,
      password: NEW_PASSWORD,
      confirmPassword: NEW_PASSWORD,
    });
    expect(res.body.error.code).toBe('LINK_INVALID');
  });
});

describe('POST /auth/change-password', () => {
  it('requires the current password', async () => {
    const { client } = await signedInCustomer();
    const res = await client.post('/api/v1/auth/change-password', {
      currentPassword: 'not my password',
      newPassword: NEW_PASSWORD,
      confirmPassword: NEW_PASSWORD,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_CURRENT_PASSWORD');
  });

  it('changes the password and signs out other sessions only', async () => {
    const { client } = await signedInCustomer();
    const other = browser(app);
    await other.post('/api/v1/auth/login', { email: EMAIL, password: PASSWORD });
    expect((await other.get('/api/v1/auth/me')).status).toBe(200);

    const res = await client.post('/api/v1/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      confirmPassword: NEW_PASSWORD,
    });
    expect(res.status).toBe(200);
    expect((await client.get('/api/v1/auth/me')).status).toBe(200);
    expect((await other.get('/api/v1/auth/me')).status).toBe(401);

    const login = await browser(app).post('/api/v1/auth/login', {
      email: EMAIL,
      password: NEW_PASSWORD,
    });
    expect(login.status).toBe(200);
  });

  it('requires authentication', async () => {
    const res = await browser(app).post('/api/v1/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      confirmPassword: NEW_PASSWORD,
    });
    expect(res.status).toBe(401);
  });
});

describe('GET /auth/session (SPA bootstrap)', () => {
  it('answers 200 { user: null } to anonymous visitors, without cookies or caching', async () => {
    const res = await request(app).get('/api/v1/auth/session');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ user: null, canRefresh: false });
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('returns the signed-in user, never token values', async () => {
    const { client, cookies } = await signedInCustomer();
    const res = await client.get('/api/v1/auth/session');
    expect(res.status).toBe(200);
    expect(res.body.data.canRefresh).toBe(false);
    expect(res.body.data.user).toMatchObject({ email: EMAIL, accountType: 'customer' });
    const body = JSON.stringify(res.body);
    expect(body).not.toContain(cookies[env.ACCESS_COOKIE_NAME].value);
    expect(body).not.toContain(cookies[env.REFRESH_COOKIE_NAME].value);
    expect(body).not.toMatch(/passwordHash|tokenHash/);
  });

  it('reports canRefresh when the access token is missing but a refresh cookie exists', async () => {
    const { cookies } = await signedInCustomer();
    const refreshOnly = await request(app)
      .get('/api/v1/auth/session')
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${cookies[env.REFRESH_COOKIE_NAME].value}`);
    expect(refreshOnly.status).toBe(200);
    expect(refreshOnly.body.data).toEqual({ user: null, canRefresh: true });
  });

  it('treats a forged or revoked access token as anonymous (200, no error)', async () => {
    const { client, cookies } = await signedInCustomer();
    const forged = await request(app)
      .get('/api/v1/auth/session')
      .set('Cookie', `${env.ACCESS_COOKIE_NAME}=${cookies[env.ACCESS_COOKIE_NAME].value}xx`);
    expect(forged.status).toBe(200);
    expect(forged.body.data).toEqual({ user: null, canRefresh: false });

    await client.post('/api/v1/auth/logout');
    const revoked = await request(app)
      .get('/api/v1/auth/session')
      .set('Cookie', `${env.ACCESS_COOKIE_NAME}=${cookies[env.ACCESS_COOKIE_NAME].value}`);
    expect(revoked.body.data.user).toBeNull();
  });

  it('does not consume the refresh rate limit (anonymous traffic cannot exhaust it)', async () => {
    const limited = createTestApp({
      authRateLimits: { tokens: { perIp: { windowMs: 60_000, limit: 1 } } },
    });
    for (let i = 0; i < 5; i += 1) {
      expect((await request(limited).get('/api/v1/auth/session')).status).toBe(200);
    }
    const { cookies } = await signedInCustomer();
    const res = await request(limited)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', `${env.REFRESH_COOKIE_NAME}=${cookies[env.REFRESH_COOKIE_NAME].value}`);
    expect(res.status).toBe(200);
  });
});

describe('POST /auth/refresh failure handling', () => {
  it('keeps the cookies when refresh fails for a temporary server reason (5xx)', async () => {
    const { client } = await signedInCustomer();
    const spy = vi
      .spyOn(Session, 'findOne')
      .mockRejectedValueOnce(new Error('database unavailable'));
    const res = await client.post('/api/v1/auth/refresh');
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(res.headers['set-cookie']).toBeUndefined();
    // The session still works once the server recovers.
    expect((await client.post('/api/v1/auth/refresh')).status).toBe(200);
  });

  it('returns a rate-limit error without clearing cookies', async () => {
    const limited = createTestApp({
      authRateLimits: { tokens: { perIp: { windowMs: 60_000, limit: 1 } } },
    });
    const client = browser(limited);
    await client.post('/api/v1/auth/refresh'); // uses the single allowed request
    const res = await client.post('/api/v1/auth/refresh');
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});

describe('POST /auth/change-password abuse protection', () => {
  const change = (client, currentPassword, newPassword = NEW_PASSWORD) =>
    client.post('/api/v1/auth/change-password', {
      currentPassword,
      newPassword,
      confirmPassword: newPassword,
    });

  /** Registers, verifies and signs in `email` against `target`. */
  async function signedInOn(target, email) {
    const client = browser(target);
    await client.post('/api/v1/auth/register', registration({ email }));
    await client.post('/api/v1/auth/verify-email', { token: await verificationToken(email) });
    const login = await client.post('/api/v1/auth/login', { email, password: PASSWORD });
    expect(login.status).toBe(200);
    return client;
  }

  it('is rate limited per signed-in customer, not per shared IP', async () => {
    const limited = createTestApp({
      authRateLimits: {
        changePassword: {
          perUser: { windowMs: 60_000, limit: 2 },
          perIp: { windowMs: 60_000, limit: 100 },
        },
      },
    });
    const ada = await signedInOn(limited, EMAIL);
    const grace = await signedInOn(limited, 'grace@example.com'); // same IP, other customer

    expect((await change(ada, 'wrong pass one')).status).toBe(400);
    expect((await change(ada, 'wrong pass two')).status).toBe(400);
    const blocked = await change(ada, PASSWORD);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatchObject({
      code: 'RATE_LIMITED',
      message: 'Too many requests. Please try again later.',
    });
    expect(blocked.headers['retry-after']).toBeDefined();

    // The blocked request changed nothing, and the other customer on this IP is unaffected.
    const login = await browser(limited).post('/api/v1/auth/login', {
      email: EMAIL,
      password: PASSWORD,
    });
    expect(login.status).toBe(200);
    expect((await change(grace, PASSWORD)).status).toBe(200);
  });

  it('caps attempts per IP across accounts', async () => {
    const limited = createTestApp({
      authRateLimits: {
        changePassword: {
          perUser: { windowMs: 60_000, limit: 100 },
          perIp: { windowMs: 60_000, limit: 1 },
        },
      },
    });
    const client = await signedInOn(limited, EMAIL);
    expect((await change(client, 'wrong pass one')).status).toBe(400);
    expect((await change(client, 'wrong pass two')).status).toBe(429);
  });

  it('counts wrong current passwords toward the account lockout', async () => {
    const { client } = await signedInCustomer();
    for (let i = 0; i < 9; i += 1) {
      expect((await change(client, `wrong pass ${i}`)).status).toBe(400);
    }
    expect((await User.findOne({ email: EMAIL })).failedLoginAttempts).toBe(9);
    expect((await change(client, 'wrong pass 9')).status).toBe(400); // 10th failure locks
    expect((await User.findOne({ email: EMAIL })).lockUntil).toBeInstanceOf(Date);

    // While locked, even the right password is refused (no further argon2 check), and
    // sign-in is locked too.
    const locked = await change(client, PASSWORD);
    expect(locked.status).toBe(423);
    expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');
    const login = await browser(app).post('/api/v1/auth/login', {
      email: EMAIL,
      password: PASSWORD,
    });
    expect(login.status).toBe(423);
  });

  it('a successful change clears earlier failures and keeps only this session', async () => {
    const { client } = await signedInCustomer();
    const other = browser(app);
    await other.post('/api/v1/auth/login', { email: EMAIL, password: PASSWORD });
    expect((await change(client, 'wrong pass one')).status).toBe(400);
    expect((await change(client, PASSWORD)).status).toBe(200);

    const user = await User.findOne({ email: EMAIL });
    expect(user.failedLoginAttempts).toBe(0);
    expect(user.lockUntil).toBeNull();
    expect((await client.get('/api/v1/auth/me')).status).toBe(200);
    expect((await other.get('/api/v1/auth/me')).status).toBe(401);
    expect((await other.post('/api/v1/auth/refresh')).status).toBe(401);
  });
});

describe('registration and the global unique email index', () => {
  const insertHolder = (overrides) =>
    User.collection.insertOne({
      name: 'Holder',
      email: EMAIL,
      passwordHash: 'not-a-real-hash',
      accountType: 'customer',
      status: 'active',
      deletedAt: null,
      createdAt: new Date(),
      ...overrides,
    });

  it.each([
    ['a staff account', { accountType: 'staff' }],
    ['a soft-deleted customer', { status: 'deleted', deletedAt: new Date() }],
  ])('answers the usual 202 for an email held by %s and sends no email', async (label, holder) => {
    const baseline = await registerUser(browser(app), { email: 'fresh@example.com' });
    await mail.inbox('fresh@example.com');
    await mail.clear();
    await insertHolder(holder);

    // The customer lookup misses, so the insert hits E11000 on the unique email index.
    const res = await registerUser(browser(app));
    expect(withoutRequestId(res.body)).toEqual(withoutRequestId(baseline.body));
    expect(await User.countDocuments({ email: EMAIL })).toBe(1);
    expect(await mail.inbox(EMAIL)).toEqual([]);
  });

  it('a duplicate-key race (another registration wins between lookup and insert) still answers 202', async () => {
    const baseline = await registerUser(browser(app), { email: 'fresh@example.com' });
    // Simulate the race: the lookup sees no account, then the competing insert lands first.
    const realFindOne = User.findOne.bind(User);
    let raced = false;
    const spy = vi.spyOn(User, 'findOne').mockImplementation((filter, ...rest) => {
      if (!raced && filter?.email === EMAIL) {
        raced = true;
        return insertHolder({}).then(() => null);
      }
      return realFindOne(filter, ...rest);
    });
    const res = await registerUser(browser(app));
    spy.mockRestore();

    expect(raced).toBe(true);
    expect(withoutRequestId(res.body)).toEqual(withoutRequestId(baseline.body));
    expect(await User.countDocuments({ email: EMAIL })).toBe(1);
    // The winner is a real (unverified) customer: it gets a fresh verification link.
    const [message] = await mail.inbox(EMAIL);
    expect(message.subject).toMatch(/confirm your email/i);
  });

  it('concurrent registrations for one email all get the same 202 and create one account', async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () => browser(app).post('/api/v1/auth/register', registration())),
    );
    expect(results.map((r) => r.status)).toEqual([202, 202, 202, 202]);
    const bodies = new Set(results.map((r) => JSON.stringify(withoutRequestId(r.body))));
    expect(bodies.size).toBe(1);
    expect(await User.countDocuments({ email: EMAIL })).toBe(1);
  });
});
