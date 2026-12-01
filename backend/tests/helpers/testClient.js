import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/config/logger.js';

export const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'correct horse battery';

const generous = { windowMs: 60_000, limit: 10_000 };
export const NO_AUTH_RATE_LIMITS = {
  login: { perIp: generous, perIpEmail: generous },
  adminLogin: { perIp: generous, perIpEmail: generous },
  emailing: { perIp: generous, perEmail: generous },
  tokens: { perIp: generous },
  changePassword: { perIp: generous, perUser: generous },
};

export const createTestApp = (options = {}) =>
  createApp({
    authRateLimits: NO_AUTH_RATE_LIMITS,
    uploadRateLimit: generous,
    orderRateLimit: generous,
    paymentRateLimit: generous,
    guestRateLimits: { order: generous, lookup: generous, payment: generous },
    newsletterRateLimit: generous,
    // Tests place many orders from one IP; the order limit's own tests turn it on.
    orderLimits: false,
    logger: createLogger({ level: 'silent' }),
    ...options,
  });

/**
 * A browser-like client: keeps cookies between requests (supertest agent) and sends the
 * allowed Origin on state-changing requests, as the SPA does.
 */
export function browser(app) {
  const agent = request.agent(app);
  const withOrigin = (req) => req.set('Origin', ORIGIN);
  return {
    agent,
    get: (path) => agent.get(path),
    post: (path, body) => withOrigin(agent.post(path)).send(body ?? {}),
    patch: (path, body) => withOrigin(agent.patch(path)).send(body ?? {}),
    delete: (path) => withOrigin(agent.delete(path)),
  };
}

export const registration = (overrides = {}) => ({
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  password: PASSWORD,
  confirmPassword: PASSWORD,
  acceptTerms: true,
  ...overrides,
});

/** Parses Set-Cookie headers into { name: { value, attributes } }. */
export function parseSetCookies(res) {
  const out = {};
  for (const header of res.headers['set-cookie'] ?? []) {
    const [pair, ...attrs] = header.split(';').map((s) => s.trim());
    const index = pair.indexOf('=');
    out[pair.slice(0, index)] = {
      value: pair.slice(index + 1),
      attributes: attrs.map((a) => a.toLowerCase()),
    };
  }
  return out;
}
