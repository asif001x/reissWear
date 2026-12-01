// Request schemas come from @shop/shared so the SPA validates exactly what the API accepts.
export { emailBody } from '@shop/shared/schemas/common';
export {
  acceptInviteBody,
  adminLoginBody,
  changePasswordBody,
  loginBody,
  registerBody,
  resetPasswordBody,
  verifyEmailBody,
} from '@shop/shared/schemas/auth';
