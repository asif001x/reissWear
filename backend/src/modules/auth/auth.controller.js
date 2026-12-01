import { env } from '../../config/env.js';
import { readCookie } from '../../lib/cookies.js';
import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import { verifyAccessToken } from '../../lib/tokens.js';
import { clearAuthCookies, setAuthCookies } from './auth.cookies.js';
import * as authService from './auth.service.js';

// HTTP only: read the request, call the service, shape the response and cookies.

const ACCEPTED_REGISTER =
  'Thanks! If this email can be used for a new account, a confirmation link is on its way. Please check your inbox.';
const ACCEPTED_REGISTER_OPEN =
  'Thanks! If this email can be used for a new account, it is ready: you can sign in now.';
const ACCEPTED_EMAIL =
  'If an account matches that email, a message is on its way. Please check your inbox.';

export async function register(req, res) {
  const { verificationRequired } = await authService.register(req.body);
  // Same response for new and existing emails (no enumeration); it only reflects the setting.
  sendSuccess(
    res,
    { verificationRequired },
    { status: 202, message: verificationRequired ? ACCEPTED_REGISTER : ACCEPTED_REGISTER_OPEN },
  );
}

export async function login(req, res) {
  const { user, ...tokens } = await authService.login(req.body, requestContext(req));
  setAuthCookies(res, tokens);
  sendSuccess(res, { user }, { message: 'Signed in' });
}

export async function adminLogin(req, res) {
  const { user, ...tokens } = await authService.adminLogin(req.body, requestContext(req));
  setAuthCookies(res, tokens);
  sendSuccess(res, { user }, { message: 'Signed in' });
}

export async function acceptInvite(req, res) {
  await authService.acceptStaffInvite(req.body, requestContext(req));
  sendSuccess(res, null, { message: 'Your staff account is ready. Please sign in.' });
}

export async function refresh(req, res) {
  try {
    const { user, ...tokens } = await authService.refresh(
      readCookie(req, env.REFRESH_COOKIE_NAME),
      requestContext(req),
    );
    setAuthCookies(res, tokens);
    sendSuccess(res, { user });
  } catch (err) {
    // An invalid, expired or revoked refresh token ends the browser session. A temporary
    // failure (e.g. the database is unreachable → 5xx) must not: the session is still valid.
    if (err?.status === 401) clearAuthCookies(res);
    throw err;
  }
}

export async function logout(req, res) {
  // Revoke by refresh token and, if present, by the session named in a still-valid access token.
  // Expired or missing tokens are fine: logout always succeeds and clears the cookies.
  const accessToken = readCookie(req, env.ACCESS_COOKIE_NAME);
  const sessionId = accessToken
    ? await verifyAccessToken(accessToken).then(
        (claims) => claims.sid,
        () => undefined,
      )
    : undefined;
  await authService.logout(
    { refreshToken: readCookie(req, env.REFRESH_COOKIE_NAME), sessionId },
    requestContext(req),
  );
  clearAuthCookies(res);
  res.status(204).end();
}

/**
 * Session bootstrap: always 200, so anonymous page loads produce no 401 and never touch the
 * refresh endpoint (or its rate limit). `canRefresh` tells the SPA a refresh cookie exists, so
 * POST /auth/refresh is worth one attempt. Token values are never part of the response.
 */
export async function session(req, res) {
  const user = await authService.getSessionUser(readCookie(req, env.ACCESS_COOKIE_NAME));
  const canRefresh = !user && readCookie(req, env.REFRESH_COOKIE_NAME) !== undefined;
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { user, canRefresh });
}

export async function me(req, res) {
  sendSuccess(res, { user: await authService.getCurrentUser(req.user.id) });
}

export async function verifyEmail(req, res) {
  await authService.verifyEmail(req.body.token);
  sendSuccess(res, null, { message: 'Your email address is confirmed. You can now sign in.' });
}

export async function resendVerification(req, res) {
  await authService.resendVerification(req.body.email);
  sendSuccess(res, null, { status: 202, message: ACCEPTED_EMAIL });
}

export async function forgotPassword(req, res) {
  await authService.forgotPassword(req.body.email);
  sendSuccess(res, null, { status: 202, message: ACCEPTED_EMAIL });
}

export async function resetPassword(req, res) {
  await authService.resetPassword(req.body);
  clearAuthCookies(res); // every session was revoked: sign in again with the new password
  sendSuccess(res, null, { message: 'Your password has been reset. Please sign in.' });
}

export async function changePassword(req, res) {
  await authService.changePassword(
    { userId: req.user.id, sessionId: req.user.sessionId },
    req.body,
    { actor: req.user, context: requestContext(req) },
  );
  sendSuccess(res, null, { message: 'Password changed. Other devices have been signed out.' });
}
