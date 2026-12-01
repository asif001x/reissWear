import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import * as auth from './auth.controller.js';
import {
  acceptInviteBody,
  adminLoginBody,
  changePasswordBody,
  emailBody,
  loginBody,
  registerBody,
  resetPasswordBody,
  verifyEmailBody,
} from './auth.validation.js';

/**
 * /api/v1/auth. Rate limiters run before validation so malformed floods are limited too.
 * @param {ReturnType<typeof import('../../middleware/rateLimiters.js').createAuthRateLimiters>} limiters
 */
export function createAuthRouter(limiters) {
  const router = Router();

  router.post('/register', limiters.emailing, validate({ body: registerBody }), auth.register);
  router.post('/login', limiters.login, validate({ body: loginBody }), auth.login);
  // Staff only (Phase 2): stricter limits; customers get the generic INVALID_CREDENTIALS.
  router.post(
    '/admin/login',
    limiters.adminLogin,
    validate({ body: adminLoginBody }),
    auth.adminLogin,
  );
  router.post(
    '/admin/accept-invite',
    limiters.tokens,
    validate({ body: acceptInviteBody }),
    auth.acceptInvite,
  );
  router.post('/refresh', limiters.tokens, auth.refresh);
  router.post('/logout', auth.logout);
  router.get('/me', authenticate, auth.me);
  // Session bootstrap for the SPA: 200 for everyone, so anonymous page loads cost no refresh.
  router.get('/session', auth.session);

  router.post(
    '/verify-email',
    limiters.tokens,
    validate({ body: verifyEmailBody }),
    auth.verifyEmail,
  );
  router.post(
    '/resend-verification',
    limiters.emailing,
    validate({ body: emailBody }),
    auth.resendVerification,
  );
  router.post(
    '/forgot-password',
    limiters.emailing,
    validate({ body: emailBody }),
    auth.forgotPassword,
  );
  router.post(
    '/reset-password',
    limiters.tokens,
    validate({ body: resetPasswordBody }),
    auth.resetPassword,
  );
  router.post(
    '/change-password',
    authenticate,
    limiters.changePassword,
    validate({ body: changePasswordBody }),
    auth.changePassword,
  );

  return router;
}
