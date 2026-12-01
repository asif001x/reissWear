import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { errors as joseErrors, jwtVerify, SignJWT } from 'jose';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { env } from '../config/env.js';
import { ApiError } from './ApiError.js';

/** 256-bit random value, base64url (43 chars). Used for refresh tokens and email links. */
export const randomToken = () => randomBytes(32).toString('base64url');

/** Only this hash is stored, so a database leak does not reveal usable tokens. */
export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

const encoder = new TextEncoder();
const signingKey = () => encoder.encode(env.JWT_ACCESS_SECRET);
// The previous secret is accepted for verification during a rotation window (SECURITY.md §9).
const verificationKeys = () =>
  [env.JWT_ACCESS_SECRET, env.JWT_ACCESS_SECRET_PREVIOUS]
    .filter(Boolean)
    .map((s) => encoder.encode(s));

/**
 * Short-lived access token. `sid` binds it to a server-side session, so revoking the session
 * (logout, password change/reset, reuse detection) also invalidates the access token.
 * @param {{ userId: string, sessionId: string, accountType: string }} claims
 */
export function signAccessToken({ userId, sessionId, accountType }) {
  return new SignJWT({ type: 'access', sid: sessionId, acct: accountType })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setJti(randomUUID())
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(signingKey());
}

/**
 * Verifies signature (HS256 only), issuer, audience, expiry and token type.
 * @returns {Promise<{ sub: string, sid: string, acct: string }>}
 */
export async function verifyAccessToken(token) {
  for (const key of verificationKeys()) {
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: ['HS256'],
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
      });
      if (payload.type !== 'access' || !payload.sub || !payload.sid) break;
      return payload;
    } catch (err) {
      if (err instanceof joseErrors.JWTExpired) {
        throw new ApiError(401, ERROR_CODES.TOKEN_EXPIRED, 'Your session has expired');
      }
      // Wrong key (e.g. signed with the previous secret): try the next one.
      if (err instanceof joseErrors.JWSSignatureVerificationFailed) continue;
      break;
    }
  }
  throw new ApiError(
    401,
    ERROR_CODES.INVALID_TOKEN,
    'Your session is invalid. Please sign in again',
  );
}
