import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  AUDIT_ACTIONS,
  AUDIT_ACTOR_TYPES,
  AUDIT_OUTCOMES,
  AUDIT_TARGET_TYPES,
} from '@shop/shared/constants/audit';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { EMAIL_TYPES } from '@shop/shared/constants/emailNotifications';
import {
  assertEmailConfigured,
  isEmailConfigured,
  sendEmailInBackground,
} from '../../integrations/email/index.js';
import {
  accountExistsMessage,
  resetPasswordMessage,
  verifyEmailMessage,
} from '../../integrations/email/templates/index.js';
import { ApiError } from '../../lib/ApiError.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from '../../lib/password.js';
import { hashToken, randomToken, signAccessToken, verifyAccessToken } from '../../lib/tokens.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { getRoleForPrincipal } from '../roles/roles.service.js';
import {
  sendPasswordResetConfirmationEmail,
  sendWelcomeEmail,
} from '../notifications/notifications.service.js';
import { getEmailBranding, isEmailVerificationRequired } from '../settings/settings.service.js';
import { USER_STATUS, User } from '../users/user.model.js';
import { toPublicUser } from '../users/users.service.js';
import { AUTH_TOKEN_TYPES, AuthToken } from './authToken.model.js';
import { Session } from './session.model.js';

export const AUTH_LIMITS = Object.freeze({
  VERIFICATION_TTL_MS: 24 * 60 * 60 * 1000,
  RESET_TTL_MS: 30 * 60 * 1000,
  STAFF_INVITE_TTL_MS: 72 * 60 * 60 * 1000, // D3: 72 h, single use
  MAX_FAILED_LOGINS: 10,
  LOCK_MS: 15 * 60 * 1000,
  // Two tabs refreshing at the same moment: the slower one presents a token rotated a moment
  // ago. Inside this window that is a race, not theft, so the family is not revoked.
  REFRESH_REUSE_GRACE_MS: 10 * 1000,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const sessionTtlMs = (persistent) =>
  (persistent ? env.REFRESH_TOKEN_REMEMBER_TTL_DAYS : env.REFRESH_TOKEN_TTL_DAYS) * DAY_MS;

const invalidCredentials = () =>
  new ApiError(401, ERROR_CODES.INVALID_CREDENTIALS, 'Incorrect email or password');
const invalidSession = () =>
  new ApiError(401, ERROR_CODES.INVALID_TOKEN, 'Your session is invalid. Please sign in again');

/** A SPA link carrying a single-use token in the URL fragment (never sent to servers or logs). */
export const link = (path, token) => `${env.CLIENT_URL}${path}#token=${encodeURIComponent(token)}`;

/**
 * New single-use link token; older unused tokens of the same type stop working. Delete + insert
 * run in one transaction (the caller's, or a new one).
 */
export async function issueLinkToken(userId, type, ttlMs, session) {
  if (!session) return inTransaction((s) => issueLinkToken(userId, type, ttlMs, s));
  const token = randomToken();
  await AuthToken.deleteMany({ user: userId, type, usedAt: null }, { session });
  await AuthToken.create(
    [{ user: userId, type, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + ttlMs) }],
    { session },
  );
  return token;
}

/** Mandatory (security) email: never subject to the optional email switches. */
function sendVerificationEmail(user, token) {
  sendEmailInBackground(EMAIL_TYPES.EMAIL_VERIFICATION, async () => ({
    to: user.email,
    ...verifyEmailMessage({
      brand: await getEmailBranding(),
      name: user.name,
      url: link('/verify-email', token),
      expiresInMs: AUTH_LIMITS.VERIFICATION_TTL_MS,
    }),
  }));
}

/**
 * Validates a single-use link token without consuming it.
 * @returns {Promise<import('mongoose').Document>}
 */
async function findUsableLinkToken(rawToken, type) {
  const record = await AuthToken.findOne({ tokenHash: hashToken(rawToken), type });
  if (!record) {
    throw ApiError.badRequest(ERROR_CODES.LINK_INVALID, 'This link is invalid.');
  }
  if (record.usedAt) {
    throw ApiError.badRequest(ERROR_CODES.LINK_USED, 'This link has already been used.');
  }
  if (record.expiresAt <= new Date()) {
    throw ApiError.badRequest(ERROR_CODES.LINK_EXPIRED, 'This link has expired.');
  }
  return record;
}

/** Marks the token used atomically; a second concurrent use loses the race and fails. */
async function consumeLinkToken(record, session) {
  const claimed = await AuthToken.findOneAndUpdate(
    { _id: record._id, usedAt: null },
    { $set: { usedAt: new Date() } },
    { session },
  );
  if (!claimed)
    throw ApiError.badRequest(ERROR_CODES.LINK_USED, 'This link has already been used.');
}

const isDuplicateEmail = (err) => err?.code === 11000 && Boolean(err.keyPattern?.email);

const findCustomerByEmail = (email) =>
  User.findOne({ email, accountType: ACCOUNT_TYPES.CUSTOMER, deletedAt: null });

const findStaffByEmail = (email) =>
  User.findOne({ email, accountType: ACCOUNT_TYPES.STAFF, deletedAt: null });

/** The client shape of `user`; staff get their role's current slug, name and permissions. */
async function publicUserFor(user) {
  if (user.accountType !== ACCOUNT_TYPES.STAFF) return toPublicUser(user);
  return toPublicUser(user, await getRoleForPrincipal(user.role));
}

/** Audit actor snapshot for a user document (role = the role's slug, staff only). */
export const auditActor = (user, roleSlug = null) => ({
  id: user._id.toString(),
  accountType: user.accountType,
  email: user.email,
  role: roleSlug,
});

/** Audit target for an account: `staff` or `user` (customer). */
export const auditTarget = (user) => ({
  targetType:
    user.accountType === ACCOUNT_TYPES.STAFF ? AUDIT_TARGET_TYPES.STAFF : AUDIT_TARGET_TYPES.USER,
  targetId: user._id,
});

/** Revokes every live session of a user (sign-out everywhere). */
export const revokeAllSessions = (userId, { session, now = new Date() } = {}) =>
  Session.updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt: now } }, { session });

/**
 * Registration is enumeration-safe: the caller always gets the same response, which only says
 * whether email verification is required (the persisted `requireEmailVerification` setting,
 * read on every call). With verification ON:
 * - new email → unverified account + verification email
 * - existing unverified account → a fresh verification email (the owner may have lost it)
 * - existing verified account → an "account already exists" email, nothing changes
 * With verification OFF (the default): the new account is usable at once and no verification
 * email is sent (it stays unverified: `emailVerifiedAt` is only set by a verification link or
 * a password reset); an existing account gets the "account already exists" email if email
 * delivery is configured. Registration then works without email (no RESEND_API_KEY).
 * A usable new account gets the optional welcome email (sendWelcomeEmail).
 * @returns {Promise<{ verificationRequired: boolean }>}
 */
export async function register({ name, email, password, marketingOptIn }) {
  const verificationRequired = await isEmailVerificationRequired();
  if (verificationRequired) assertEmailConfigured();
  // Hash first on every path so response time does not reveal whether the email exists.
  const passwordHash = await hashPassword(password);
  const result = { verificationRequired };

  const existing = await findCustomerByEmail(email);
  if (existing) {
    await notifyExistingAccount(existing, { verificationRequired });
    return result;
  }

  let created;
  try {
    created = await inTransaction(async (session) => {
      const [user] = await User.create(
        [
          {
            name,
            email,
            passwordHash,
            marketingOptIn: Boolean(marketingOptIn),
            acceptedTermsAt: new Date(),
          },
        ],
        { session },
      );
      const token = verificationRequired
        ? await issueLinkToken(
            user._id,
            AUTH_TOKEN_TYPES.EMAIL_VERIFICATION,
            AUTH_LIMITS.VERIFICATION_TTL_MS,
            session,
          )
        : null;
      return { user, token };
    });
  } catch (err) {
    if (!isDuplicateEmail(err)) throw err;
    // The unique email index is global, so the holder may be a customer that registered a
    // moment ago (a race), or an account this lookup does not cover (staff, soft-deleted).
    // Either way the caller gets the same 202 as every other registration (no enumeration).
    const holder = await findCustomerByEmail(email);
    if (holder) {
      await notifyExistingAccount(holder, { verificationRequired });
      return result;
    }
    // Not a customer account: send nothing (no customer email for a staff or deleted account).
    logger.info({ event: 'auth.register_email_unavailable' }, 'Registration for a reserved email');
    return result;
  }
  logger.info(
    { event: 'auth.registered', userId: created.user.id, verificationRequired },
    'Customer registered',
  );
  if (created.token) sendVerificationEmail(created.user, created.token);
  // Usable at once (verification OFF): welcome now. Otherwise when the address is verified.
  else sendWelcomeEmail(created.user);
  return result;
}

async function notifyExistingAccount(user, { verificationRequired }) {
  if (user.status !== USER_STATUS.ACTIVE) return;
  if (!verificationRequired && !isEmailConfigured()) return;
  if (!user.emailVerifiedAt && verificationRequired) {
    const token = await issueLinkToken(
      user._id,
      AUTH_TOKEN_TYPES.EMAIL_VERIFICATION,
      AUTH_LIMITS.VERIFICATION_TTL_MS,
    );
    sendVerificationEmail(user, token);
    return;
  }
  sendEmailInBackground(EMAIL_TYPES.ACCOUNT_EXISTS, async () => ({
    to: user.email,
    ...accountExistsMessage({
      brand: await getEmailBranding(),
      name: user.name,
      signInUrl: `${env.CLIENT_URL}/login`,
      resetUrl: `${env.CLIENT_URL}/forgot-password`,
    }),
  }));
}

async function createSession(user, { persistent, familyId = randomUUID(), meta = {} }, session) {
  const refreshToken = randomToken();
  const [record] = await Session.create(
    [
      {
        user: user._id,
        tokenHash: hashToken(refreshToken),
        familyId,
        persistent: Boolean(persistent),
        userAgent: meta.userAgent?.slice(0, 300) ?? null,
        ip: meta.ip ?? null,
        expiresAt: new Date(Date.now() + sessionTtlMs(persistent)),
      },
    ],
    { session },
  );
  const accessToken = await signAccessToken({
    userId: user.id,
    sessionId: record.id,
    accountType: user.accountType,
  });
  return { accessToken, refreshToken, persistent: Boolean(persistent), sessionId: record.id };
}

/**
 * Customer sign-in. The same INVALID_CREDENTIALS error (and similar timing) is returned for an
 * unknown email and a wrong password. Account state is only revealed after a correct password.
 */
export async function login({ email, password, rememberMe }, meta) {
  const user = await findCustomerByEmail(email).select('+passwordHash');
  if (!user || user.status === USER_STATUS.DELETED) {
    await verifyAgainstDummy(password);
    throw invalidCredentials();
  }

  assertNotLocked(user);

  if (!(await verifyPassword(user.passwordHash, password))) {
    await recordFailedPassword(user, 'auth.login_failed', { context: meta });
    throw invalidCredentials();
  }

  if (user.status === USER_STATUS.SUSPENDED) {
    throw ApiError.forbidden(ERROR_CODES.ACCOUNT_SUSPENDED, 'This account has been suspended.');
  }
  // Only while the setting requires it (read now, never cached); staff never reach this.
  if (!user.emailVerifiedAt && (await isEmailVerificationRequired())) {
    throw ApiError.forbidden(
      ERROR_CODES.EMAIL_NOT_VERIFIED,
      'Please confirm your email address before signing in.',
    );
  }

  await User.updateOne(
    { _id: user._id },
    { $set: { failedLoginAttempts: 0, lockUntil: null, lastLoginAt: new Date() } },
  );
  const tokens = await createSession(user, { persistent: rememberMe, meta });
  logger.info({ event: 'auth.login', userId: user.id }, 'Customer signed in');
  return { user: toPublicUser(user), ...tokens };
}

/**
 * Staff sign-in (POST /auth/admin/login). Same session and cookies as customers (D2), but only
 * staff accounts are looked up: a customer email, an unknown email, a removed staff member and
 * an invitation not yet accepted all get the same INVALID_CREDENTIALS (and similar timing), and
 * never touch a customer's lockout counter. Account state is only revealed after a correct
 * password. Staff sessions are never persistent ("remember me" is not offered).
 */
export async function adminLogin({ email, password }, meta = {}) {
  const user = await findStaffByEmail(email).select('+passwordHash');
  // Failed attempts on a known staff account are audited (D6: unknown emails and customer
  // emails are not, they only reach the request log). The attempt is anonymous; the target is
  // the account. The password, and why it failed, are never shown to the caller.
  const auditFailure = (reason) =>
    audit.recordSafely({
      action: AUDIT_ACTIONS.AUTH_ADMIN_LOGIN_FAILED,
      outcome: AUDIT_OUTCOMES.FAILURE,
      actorType: AUDIT_ACTOR_TYPES.ANONYMOUS,
      ...auditTarget(user),
      metadata: { reason },
      context: meta,
    });

  if (!user || user.status === USER_STATUS.DELETED || user.status === USER_STATUS.INVITED) {
    await verifyAgainstDummy(password);
    if (user) {
      await auditFailure(
        user.status === USER_STATUS.INVITED ? 'invitation_pending' : 'account_removed',
      );
    }
    throw invalidCredentials();
  }

  if (isLocked(user)) {
    await auditFailure('locked');
    assertNotLocked(user);
  }

  if (!(await verifyPassword(user.passwordHash, password))) {
    await auditFailure('wrong_password');
    await recordFailedPassword(user, 'auth.admin_login_failed', { context: meta });
    throw invalidCredentials();
  }

  if (user.status === USER_STATUS.SUSPENDED) {
    await auditFailure('suspended');
    throw ApiError.forbidden(ERROR_CODES.ACCOUNT_SUSPENDED, 'This account has been suspended.');
  }
  const role = await getRoleForPrincipal(user.role);
  if (!role) {
    await auditFailure('no_role');
    throw ApiError.forbidden(ERROR_CODES.FORBIDDEN, 'This staff account has no role assigned.');
  }

  // The new session and its audit entry are committed together.
  const tokens = await inTransaction(async (session) => {
    await User.updateOne(
      { _id: user._id },
      { $set: { failedLoginAttempts: 0, lockUntil: null, lastLoginAt: new Date() } },
      { session },
    );
    const created = await createSession(user, { persistent: false, meta }, session);
    await audit.record(
      {
        action: AUDIT_ACTIONS.AUTH_ADMIN_LOGIN,
        actor: auditActor(user, role.slug),
        ...auditTarget(user),
        metadata: { sessionId: created.sessionId },
        context: meta,
      },
      { session },
    );
    return created;
  });
  logger.info({ event: 'auth.admin_login', userId: user.id }, 'Staff signed in');
  return { user: toPublicUser(user, role), ...tokens };
}

const isLocked = (user) => Boolean(user.lockUntil && user.lockUntil > new Date());

function assertNotLocked(user) {
  if (isLocked(user)) {
    throw new ApiError(
      423,
      ERROR_CODES.ACCOUNT_LOCKED,
      'Too many failed sign-in attempts. Try again in a few minutes or reset your password.',
    );
  }
}

/**
 * Counts a wrong password (sign-in or change-password) toward the shared lockout: after
 * MAX_FAILED_LOGINS the account is locked for LOCK_MS.
 */
async function recordFailedPassword(user, event, { context = null, actor = null } = {}) {
  const updated = await User.findOneAndUpdate(
    { _id: user._id },
    { $inc: { failedLoginAttempts: 1 } },
    { returnDocument: 'after', projection: { failedLoginAttempts: 1 } },
  );
  if (updated.failedLoginAttempts >= AUTH_LIMITS.MAX_FAILED_LOGINS) {
    await User.updateOne(
      { _id: user._id },
      { $set: { failedLoginAttempts: 0, lockUntil: new Date(Date.now() + AUTH_LIMITS.LOCK_MS) } },
    );
    logger.warn(
      { event: 'auth.account_locked', userId: user.id },
      'Account locked after failed password attempts',
    );
    // A security event for customers and staff alike (it is not routine traffic).
    await audit.recordSafely({
      action: AUDIT_ACTIONS.AUTH_ACCOUNT_LOCKED,
      outcome: AUDIT_OUTCOMES.FAILURE,
      ...(actor ? { actor } : { actorType: AUDIT_ACTOR_TYPES.ANONYMOUS }),
      ...auditTarget(user),
      metadata: { trigger: event, lockMinutes: AUTH_LIMITS.LOCK_MS / 60_000 },
      context,
    });
  } else {
    logger.info({ event, userId: user.id }, 'Wrong password');
  }
}

/**
 * Rotates a refresh token. Each token works once; presenting an already-rotated or revoked
 * token outside the grace window is treated as theft and revokes every session in its family.
 */
export async function refresh(refreshToken, meta) {
  if (!refreshToken) throw ApiError.unauthorized();
  const current = await Session.findOne({ tokenHash: hashToken(refreshToken) });
  if (!current) throw invalidSession();

  if (current.revokedAt || current.replacedBy) {
    const isRace =
      !current.revokedAt &&
      current.rotatedAt &&
      Date.now() - current.rotatedAt.getTime() < AUTH_LIMITS.REFRESH_REUSE_GRACE_MS;
    if (!isRace) {
      const revoked = await Session.updateMany(
        { familyId: current.familyId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
      const owner = await User.findById(current.user, { accountType: 1 }).lean();
      if (owner) {
        await audit.recordSafely({
          action: AUDIT_ACTIONS.AUTH_REFRESH_REUSE_DETECTED,
          outcome: AUDIT_OUTCOMES.FAILURE,
          actorType: AUDIT_ACTOR_TYPES.ANONYMOUS,
          ...auditTarget(owner),
          metadata: {
            sessionId: current._id,
            familyId: current.familyId,
            revokedSessions: revoked.modifiedCount,
          },
          context: meta,
        });
      }
      logger.warn(
        {
          event: 'auth.refresh_reuse_detected',
          userId: current.user.toString(),
          familyId: current.familyId,
        },
        'Refresh token reuse detected; session family revoked',
      );
    }
    throw invalidSession();
  }
  if (current.expiresAt <= new Date()) throw invalidSession();

  const user = await User.findOne({ _id: current.user, deletedAt: null });
  if (!user || user.status !== USER_STATUS.ACTIVE || (await mustVerifyFirst(user))) {
    await Session.updateOne({ _id: current._id }, { $set: { revokedAt: new Date() } });
    throw invalidSession();
  }

  const tokens = await inTransaction(async (session) => {
    const next = await createSession(
      user,
      { persistent: current.persistent, familyId: current.familyId, meta },
      session,
    );
    // Conditional claim: if another request rotated this token first, this one fails.
    const claimed = await Session.findOneAndUpdate(
      { _id: current._id, revokedAt: null, replacedBy: null },
      { $set: { replacedBy: next.sessionId, rotatedAt: new Date(), lastUsedAt: new Date() } },
      { session },
    );
    if (!claimed) throw invalidSession();
    return next;
  });
  return { user: await publicUserFor(user), ...tokens };
}

/**
 * Revokes the presented session. Safe to call with a missing, expired or already-revoked token.
 * A staff sign-out is audited (best effort: signing out always succeeds).
 */
export async function logout({ refreshToken, sessionId }, context = null) {
  const or = [];
  if (refreshToken) or.push({ tokenHash: hashToken(refreshToken) });
  if (sessionId && mongoose.isValidObjectId(sessionId)) or.push({ _id: sessionId });
  if (!or.length) return;
  const live = await Session.find({ $or: or, revokedAt: null }, { user: 1 }).lean();
  if (!live.length) return;
  await Session.updateMany(
    { _id: mongoose.trusted({ $in: live.map((s) => s._id) }), revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
  // Normally one account; the two cookies could in theory name sessions of different accounts.
  const userIds = [...new Set(live.map((s) => s.user.toString()))];
  const staff = await User.find(
    { _id: mongoose.trusted({ $in: userIds }), accountType: ACCOUNT_TYPES.STAFF },
    { email: 1, accountType: 1, role: 1 },
  ).lean();
  for (const member of staff) {
    const role = await getRoleForPrincipal(member.role);
    await audit.recordSafely({
      action: AUDIT_ACTIONS.AUTH_LOGOUT,
      actor: auditActor(member, role?.slug ?? null),
      ...auditTarget(member),
      metadata: {
        sessionIds: live.filter((s) => s.user.equals(member._id)).map((s) => s._id),
      },
      context,
    });
  }
}

/**
 * Used by `authenticate`: the access token must belong to a live session of an active user.
 * For staff, the role's **current** slug and permissions are read from the database on every
 * request (D1), so a role change, a permission edit or a deleted role applies immediately.
 * Nothing about roles or permissions is taken from the token or the request.
 * @param {{ sub: string, sid: string }} payload verified access-token claims
 * @returns {Promise<{ id: string, accountType: string, sessionId: string,
 *   role?: string | null, permissions?: string[] }>}
 */
/**
 * True for an unverified CUSTOMER while email verification is required: such a session stops
 * working (also one started while verification was OFF), so turning the setting ON restricts
 * existing unverified customers at once. Staff are never affected. The setting is only read
 * for unverified customers.
 */
async function mustVerifyFirst(user) {
  if (user.accountType !== ACCOUNT_TYPES.CUSTOMER || user.emailVerifiedAt) return false;
  return isEmailVerificationRequired();
}

export async function resolvePrincipal(payload) {
  if (!mongoose.isValidObjectId(payload.sub) || !mongoose.isValidObjectId(payload.sid)) {
    throw invalidSession();
  }
  const [user, session] = await Promise.all([
    User.findOne(
      { _id: payload.sub, deletedAt: null },
      { status: 1, accountType: 1, role: 1, email: 1, emailVerifiedAt: 1 },
    ).lean(),
    Session.findOne(
      {
        _id: payload.sid,
        user: payload.sub,
        revokedAt: null,
        expiresAt: mongoose.trusted({ $gt: new Date() }),
      },
      { _id: 1 },
    ).lean(),
  ]);
  if (!user || !session || user.status !== USER_STATUS.ACTIVE) throw invalidSession();
  if (await mustVerifyFirst(user)) throw invalidSession();
  const principal = {
    id: payload.sub,
    accountType: user.accountType,
    email: user.email,
    sessionId: payload.sid,
  };
  if (user.accountType !== ACCOUNT_TYPES.STAFF) return principal;

  // A missing role leaves role null: `requireStaff` then refuses every admin route (403).
  const role = await getRoleForPrincipal(user.role);
  return { ...principal, role: role?.slug ?? null, permissions: role?.permissions ?? [] };
}

/**
 * The user behind an access token, or null when the token is missing, expired, forged, or
 * bound to a revoked session. Other failures (e.g. the database is down) still throw.
 * @param {string | undefined} accessToken
 */
export async function getSessionUser(accessToken) {
  if (!accessToken) return null;
  try {
    const principal = await resolvePrincipal(await verifyAccessToken(accessToken));
    return await getCurrentUser(principal.id);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

export async function getCurrentUser(userId) {
  const user = await User.findOne({ _id: userId, deletedAt: null });
  if (!user) throw invalidSession();
  return publicUserFor(user);
}

export async function verifyEmail(rawToken) {
  const record = await findUsableLinkToken(rawToken, AUTH_TOKEN_TYPES.EMAIL_VERIFICATION);
  const verified = await inTransaction(async (session) => {
    await consumeLinkToken(record, session);
    return User.findOneAndUpdate(
      { _id: record.user, emailVerifiedAt: null },
      { $set: { emailVerifiedAt: new Date() } },
      { session, returnDocument: 'after', projection: { name: 1, email: 1, accountType: 1 } },
    ).lean();
  });
  logger.info({ event: 'auth.email_verified', userId: record.user.toString() }, 'Email verified');
  // First verification of a customer account: it is now usable, so welcome (at most once).
  if (verified?.accountType === ACCOUNT_TYPES.CUSTOMER) sendWelcomeEmail(verified);
}

/** Always succeeds from the caller's point of view (no enumeration). */
export async function resendVerification(email) {
  assertEmailConfigured();
  const user = await findCustomerByEmail(email);
  if (!user || user.emailVerifiedAt || user.status !== USER_STATUS.ACTIVE) return;
  const token = await issueLinkToken(
    user._id,
    AUTH_TOKEN_TYPES.EMAIL_VERIFICATION,
    AUTH_LIMITS.VERIFICATION_TTL_MS,
  );
  sendVerificationEmail(user, token);
}

/** Always succeeds from the caller's point of view (no enumeration). */
export async function forgotPassword(email) {
  assertEmailConfigured();
  const user = await findCustomerByEmail(email);
  if (!user || user.status !== USER_STATUS.ACTIVE) return;
  const token = await issueLinkToken(
    user._id,
    AUTH_TOKEN_TYPES.PASSWORD_RESET,
    AUTH_LIMITS.RESET_TTL_MS,
  );
  sendEmailInBackground(EMAIL_TYPES.PASSWORD_RESET, async () => ({
    to: user.email,
    ...resetPasswordMessage({
      brand: await getEmailBranding(),
      name: user.name,
      url: link('/reset-password', token),
      expiresInMs: AUTH_LIMITS.RESET_TTL_MS,
    }),
  }));
  logger.info(
    { event: 'auth.password_reset_requested', userId: user.id },
    'Password reset requested',
  );
}

/**
 * Sets a new password from an emailed link, revokes every session (forcing a fresh sign-in
 * everywhere) and clears any lockout. Completing the link also proves email ownership.
 */
export async function resetPassword({ token, password }) {
  const record = await findUsableLinkToken(token, AUTH_TOKEN_TYPES.PASSWORD_RESET);
  const passwordHash = await hashPassword(password);
  const now = new Date();
  const owner = await inTransaction(async (session) => {
    await consumeLinkToken(record, session);
    const user = await User.findOne({ _id: record.user, deletedAt: null }, null, { session });
    if (!user || user.status !== USER_STATUS.ACTIVE) {
      throw ApiError.badRequest(ERROR_CODES.LINK_INVALID, 'This link is invalid.');
    }
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          passwordHash,
          passwordChangedAt: now,
          failedLoginAttempts: 0,
          lockUntil: null,
          emailVerifiedAt: user.emailVerifiedAt ?? now,
        },
      },
      { session },
    );
    await revokeAllSessions(user._id, { session, now });
    await AuthToken.deleteMany(
      { user: user._id, type: AUTH_TOKEN_TYPES.PASSWORD_RESET, usedAt: null },
      { session },
    );
    return { email: user.email, name: user.name };
  });
  logger.info({ event: 'auth.password_reset', userId: record.user.toString() }, 'Password reset');
  sendPasswordResetConfirmationEmail(owner);
}

/**
 * Accepts a staff invitation (D3: 72 h, single use): sets the first password, confirms the
 * email (the link proves ownership) and activates the account. The account must still be a
 * pending invitation: a link for a cancelled invitation, or for an account that is already
 * active, is invalid. Does not sign in; the new staff member signs in at the admin login.
 */
export async function acceptStaffInvite({ token, password }, context = null) {
  const record = await findUsableLinkToken(token, AUTH_TOKEN_TYPES.STAFF_INVITE);
  const passwordHash = await hashPassword(password);
  const now = new Date();
  await inTransaction(async (session) => {
    await consumeLinkToken(record, session);
    const activated = await User.findOneAndUpdate(
      {
        _id: record.user,
        accountType: ACCOUNT_TYPES.STAFF,
        status: USER_STATUS.INVITED,
        deletedAt: null,
      },
      {
        $set: {
          passwordHash,
          status: USER_STATUS.ACTIVE,
          emailVerifiedAt: now,
          passwordChangedAt: now,
          failedLoginAttempts: 0,
          lockUntil: null,
        },
      },
      { session },
    );
    if (!activated) throw ApiError.badRequest(ERROR_CODES.LINK_INVALID, 'This link is invalid.');
    await revokeAllSessions(record.user, { session, now });
    await AuthToken.deleteMany(
      { user: record.user, type: AUTH_TOKEN_TYPES.STAFF_INVITE, usedAt: null },
      { session },
    );
    const role = await getRoleForPrincipal(activated.role);
    await audit.record(
      {
        action: AUDIT_ACTIONS.STAFF_INVITE_ACCEPTED,
        actor: auditActor(activated, role?.slug ?? null),
        ...auditTarget(activated),
        metadata: { role: role ? { id: role.id, slug: role.slug } : null },
        context,
      },
      { session },
    );
  });
  logger.info(
    { event: 'staff.invite_accepted', userId: record.user.toString() },
    'Staff invitation accepted',
  );
}

/**
 * Requires the current password; signs out every other session, keeps this one. A wrong
 * current password counts toward the account lockout (the route is also rate limited), so a
 * stolen session cannot be used to guess the password without limit.
 */
export async function changePassword(
  { userId, sessionId },
  { currentPassword, newPassword },
  { actor = null, context = null } = {},
) {
  const user = await User.findOne({ _id: userId, deletedAt: null }).select('+passwordHash');
  if (!user) throw invalidSession();
  assertNotLocked(user);
  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    await recordFailedPassword(user, 'auth.change_password_failed', { context, actor });
    throw new ApiError(
      400,
      ERROR_CODES.INVALID_CURRENT_PASSWORD,
      'Your current password is incorrect',
      [{ path: 'body.currentPassword', message: 'Your current password is incorrect' }],
    );
  }
  const passwordHash = await hashPassword(newPassword);
  const now = new Date();
  await inTransaction(async (session) => {
    await User.updateOne(
      { _id: user._id },
      { $set: { passwordHash, passwordChangedAt: now, failedLoginAttempts: 0, lockUntil: null } },
      { session },
    );
    const revoked = await Session.updateMany(
      { user: user._id, _id: mongoose.trusted({ $ne: sessionId }), revokedAt: null },
      { $set: { revokedAt: now } },
      { session },
    );
    // Staff only: a customer changing their password is routine account traffic.
    if (user.accountType === ACCOUNT_TYPES.STAFF) {
      await audit.record(
        {
          action: AUDIT_ACTIONS.AUTH_PASSWORD_CHANGED,
          actor: actor ?? auditActor(user),
          ...auditTarget(user),
          metadata: { revokedSessions: revoked.modifiedCount },
          context,
        },
        { session },
      );
    }
  });
  logger.info({ event: 'auth.password_changed', userId }, 'Password changed');
}
