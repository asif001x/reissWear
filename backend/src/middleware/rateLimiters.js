import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ApiError } from '../lib/ApiError.js';

/**
 * Per-IP limiter. Keys come from req.ip, which is only correct when `trust proxy`
 * matches the real number of proxies (TRUST_PROXY). In-memory store: a shared
 * (Redis) store is required before running more than one instance (SECURITY.md §6).
 * @param {{ windowMs: number, limit: number, keyGenerator?: (req) => string }} options
 */
export function createRateLimiter({ windowMs, limit, keyGenerator }) {
  return rateLimit({
    windowMs,
    limit,
    ...(keyGenerator && { keyGenerator }),
    standardHeaders: 'draft-6', // RateLimit-Limit / -Remaining / -Reset + Retry-After
    legacyHeaders: false,
    handler: (req, res, next) =>
      next(
        new ApiError(429, ERROR_CODES.RATE_LIMITED, 'Too many requests. Please try again later.'),
      ),
  });
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** Per-route auth limits (docs/SECURITY.md §6). Tests pass their own values to createApp. */
export const DEFAULT_AUTH_RATE_LIMITS = Object.freeze({
  login: {
    perIpEmail: { windowMs: MINUTE, limit: 5 },
    perIp: { windowMs: 15 * MINUTE, limit: 100 },
  },
  // Staff sign-in (POST /auth/admin/login): stricter than customer sign-in.
  adminLogin: {
    perIpEmail: { windowMs: MINUTE, limit: 3 },
    perIp: { windowMs: 15 * MINUTE, limit: 50 },
  },
  // register, resend-verification, forgot-password: anything that sends an email.
  emailing: { perIp: { windowMs: HOUR, limit: 5 }, perEmail: { windowMs: HOUR, limit: 3 } },
  // verify-email, reset-password, refresh: token guessing is pointless (256-bit), but cap anyway.
  tokens: { perIp: { windowMs: 15 * MINUTE, limit: 60 } },
  // change-password (authenticated): every attempt costs an argon2 verification. Keyed by the
  // signed-in user, so customers sharing an IP do not limit each other; the per-IP cap only
  // bounds one client cycling through many accounts.
  changePassword: {
    perUser: { windowMs: 15 * MINUTE, limit: 5 },
    perIp: { windowMs: 15 * MINUTE, limit: 30 },
  },
});

/** Image uploads (docs/SECURITY.md §6): per signed-in staff member. */
export const DEFAULT_UPLOAD_RATE_LIMIT = Object.freeze({ windowMs: HOUR, limit: 30 });

/** Must run after `authenticate` (keyed by req.user). One instance per app (in-memory store). */
export const createUploadRateLimiter = ({ windowMs, limit } = DEFAULT_UPLOAD_RATE_LIMIT) =>
  createRateLimiter({ windowMs, limit, keyGenerator: (req) => `upload:${req.user.id}` });

/**
 * Placing orders (docs/SECURITY.md §6): per signed-in customer. Retries of the same order reuse
 * its Idempotency-Key, so this only bounds a client creating orders in a loop.
 */
export const DEFAULT_ORDER_RATE_LIMIT = Object.freeze({ windowMs: 15 * MINUTE, limit: 20 });

/** Must run after `authenticate`. One instance per app (in-memory store). */
export const createOrderRateLimiter = ({ windowMs, limit } = DEFAULT_ORDER_RATE_LIMIT) =>
  createRateLimiter({ windowMs, limit, keyGenerator: (req) => `order:${req.user.id}` });

/**
 * Submitting manual payment details (Phase 8): per signed-in customer. Bounds transaction-id
 * guessing and screenshot uploads; a genuine customer needs one or two attempts.
 */
export const DEFAULT_PAYMENT_RATE_LIMIT = Object.freeze({ windowMs: 15 * MINUTE, limit: 10 });

/** Must run after `authenticate`. One instance per app (in-memory store). */
export const createPaymentRateLimiter = ({ windowMs, limit } = DEFAULT_PAYMENT_RATE_LIMIT) =>
  createRateLimiter({ windowMs, limit, keyGenerator: (req) => `payment:${req.user.id}` });

/**
 * Guest orders (no account), per IP: placing orders, looking an order up by number and phone
 * (bounds guessing), and submitting payment details. One instance each per app.
 */
export const DEFAULT_GUEST_RATE_LIMITS = Object.freeze({
  order: { windowMs: 15 * MINUTE, limit: 10 },
  lookup: { windowMs: 15 * MINUTE, limit: 10 },
  payment: { windowMs: 15 * MINUTE, limit: 10 },
});

export function createGuestRateLimiters(limits = DEFAULT_GUEST_RATE_LIMITS) {
  const perIp = (name) =>
    createRateLimiter({
      ...limits[name],
      keyGenerator: (req) => `guest-${name}:${ipKeyGenerator(req.ip)}`,
    });
  return { order: perIp('order'), lookup: perIp('lookup'), payment: perIp('payment') };
}

/** Newsletter sign-ups (public), per IP: bounds a client filling the list in a loop. */
export const DEFAULT_NEWSLETTER_RATE_LIMIT = Object.freeze({ windowMs: 15 * MINUTE, limit: 10 });

export const createNewsletterRateLimiter = ({ windowMs, limit } = DEFAULT_NEWSLETTER_RATE_LIMIT) =>
  createRateLimiter({
    windowMs,
    limit,
    keyGenerator: (req) => `newsletter:${ipKeyGenerator(req.ip)}`,
  });

const emailOf = (req) =>
  typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '';
// ipKeyGenerator groups IPv6 addresses by /56 so one client cannot rotate through its range.
const byIp = (req) => ipKeyGenerator(req.ip);

/**
 * Builds fresh limiter instances (in-memory store, one per app instance). Groups that
 * `overrides` leaves out keep their defaults.
 * @param {Partial<typeof DEFAULT_AUTH_RATE_LIMITS>} overrides
 */
export function createAuthRateLimiters(overrides = {}) {
  const limits = { ...DEFAULT_AUTH_RATE_LIMITS, ...overrides };
  const make = (prefix, { windowMs, limit }, keyGenerator) =>
    createRateLimiter({ windowMs, limit, keyGenerator: (req) => `${prefix}:${keyGenerator(req)}` });
  return {
    login: [
      make('login-ip', limits.login.perIp, byIp),
      make('login-ip-email', limits.login.perIpEmail, (req) => `${byIp(req)}|${emailOf(req)}`),
    ],
    adminLogin: [
      make('admin-login-ip', limits.adminLogin.perIp, byIp),
      make(
        'admin-login-ip-email',
        limits.adminLogin.perIpEmail,
        (req) => `${byIp(req)}|${emailOf(req)}`,
      ),
    ],
    emailing: [
      make('mail-ip', limits.emailing.perIp, byIp),
      make('mail-email', limits.emailing.perEmail, (req) => emailOf(req) || byIp(req)),
    ],
    tokens: [make('token-ip', limits.tokens.perIp, byIp)],
    // Must run after `authenticate` (needs req.user).
    changePassword: [
      make('pwchange-ip', limits.changePassword.perIp, byIp),
      make('pwchange-user', limits.changePassword.perUser, (req) => req.user.id),
    ],
  };
}
