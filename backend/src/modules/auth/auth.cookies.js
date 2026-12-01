import { env } from '../../config/env.js';

/**
 * Cookie strategy (ADR-013). Both cookies are httpOnly (never readable by JavaScript),
 * SameSite=Strict, Secure in production, and host-only (no Domain attribute).
 * - access token: Path=/api, lives as long as the JWT (15 min by default)
 * - refresh token: Path=/api/v1/auth only; a browser-session cookie unless "remember me"
 */
export const ACCESS_COOKIE_PATH = '/api';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

const base = () => ({ httpOnly: true, secure: env.COOKIE_SECURE, sameSite: 'strict' });

const DAY_MS = 24 * 60 * 60 * 1000;

/** @param {import('express').Response} res */
export function setAuthCookies(res, { accessToken, refreshToken, persistent }) {
  res.cookie(env.ACCESS_COOKIE_NAME, accessToken, {
    ...base(),
    path: ACCESS_COOKIE_PATH,
    maxAge: env.ACCESS_TOKEN_TTL_SECONDS * 1000,
  });
  res.cookie(env.REFRESH_COOKIE_NAME, refreshToken, {
    ...base(),
    path: REFRESH_COOKIE_PATH,
    ...(persistent && { maxAge: env.REFRESH_TOKEN_REMEMBER_TTL_DAYS * DAY_MS }),
  });
}

/** @param {import('express').Response} res */
export function clearAuthCookies(res) {
  res.clearCookie(env.ACCESS_COOKIE_NAME, { ...base(), path: ACCESS_COOKIE_PATH });
  res.clearCookie(env.REFRESH_COOKIE_NAME, { ...base(), path: REFRESH_COOKIE_PATH });
}
