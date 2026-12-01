import { env } from '../config/env.js';
import { readCookie } from '../lib/cookies.js';
import { ApiError } from '../lib/ApiError.js';
import { verifyAccessToken } from '../lib/tokens.js';
import { resolvePrincipal } from '../modules/auth/auth.service.js';

/**
 * Requires a valid access-token cookie bound to a live session of an active user.
 * Sets req.user = { id, accountType, sessionId }.
 * 401 UNAUTHENTICATED (no cookie) · TOKEN_EXPIRED (refresh and retry) · INVALID_TOKEN.
 */
export async function authenticate(req, res, next) {
  const token = readCookie(req, env.ACCESS_COOKIE_NAME);
  if (!token) throw ApiError.unauthorized();
  const payload = await verifyAccessToken(token);
  req.user = await resolvePrincipal(payload);
  next();
}
