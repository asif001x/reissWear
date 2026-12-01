import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { readCookie } from '../lib/cookies.js';
import { ApiError } from '../lib/ApiError.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

/**
 * CSRF defence for cookie authentication (ADR-013, OWASP "verifying origin with standard
 * headers"), layered on SameSite=Strict cookies. For state-changing requests:
 * - an Origin header must be in the allowlist;
 * - otherwise a Referer header's origin must be;
 * - with neither header, the request is accepted only if it carries no auth cookies
 *   (non-browser clients). Browsers always send Origin on cross-site POSTs.
 * @param {{ allowedOrigins: string[], cookieNames: string[] }} options
 */
export function requireTrustedOrigin({ allowedOrigins, cookieNames }) {
  const allowed = new Set(allowedOrigins);
  const reject = () =>
    new ApiError(403, ERROR_CODES.INVALID_ORIGIN, 'This request was blocked for your security.');

  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get('origin');
    if (origin) return next(allowed.has(origin) ? undefined : reject());
    const referer = req.get('referer');
    if (referer) return next(allowed.has(originOf(referer)) ? undefined : reject());
    const hasAuthCookie = cookieNames.some((name) => readCookie(req, name) !== undefined);
    return next(hasAuthCookie ? reject() : undefined);
  };
}
