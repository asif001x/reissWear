import { z } from 'zod';
import { email, linkToken, password } from './common.js';

/** Full name as the person writes it (one field: works for every naming convention). */
export const personName = z
  .string()
  .trim()
  .min(1, 'Enter your name')
  .max(100, 'Name must be at most 100 characters');

const passwordsMatch = (field) => (body) => body[field] === body.confirmPassword;
// `when`: check the match as soon as both fields are strings, even if another field (name,
// email, terms…) is still invalid, so the form shows every problem at once.
const bothPresent =
  (...fields) =>
  (payload) =>
    fields.every((f) => typeof payload.value?.[f] === 'string');
const confirmMismatch = (field) => ({
  message: 'Passwords do not match',
  path: ['confirmPassword'],
  when: bothPresent(field, 'confirmPassword'),
});

export const registerBody = z
  .strictObject({
    name: personName,
    email,
    password,
    confirmPassword: z.string().min(1, 'Confirm your password').max(128),
    acceptTerms: z.literal(true, { error: 'You must accept the terms to create an account' }),
    marketingOptIn: z.boolean().optional(),
  })
  .refine(passwordsMatch('password'), confirmMismatch('password'));

// Login only checks presence; the password policy is applied where a password is set.
export const loginBody = z.strictObject({
  email,
  password: z.string().min(1, 'Password is required').max(128),
  rememberMe: z.boolean().optional(),
});

// Staff sign-in: no "remember me" (staff sessions end with the browser session).
export const adminLoginBody = z.strictObject({
  email,
  password: z.string().min(1, 'Password is required').max(128),
});

export const verifyEmailBody = z.strictObject({ token: linkToken });

export const resetPasswordBody = z
  .strictObject({
    token: linkToken,
    password,
    confirmPassword: z.string().min(1, 'Confirm your password').max(128),
  })
  .refine(passwordsMatch('password'), confirmMismatch('password'));

// Accepting a staff invitation sets the first password (same policy as a reset).
export const acceptInviteBody = resetPasswordBody;

export const changePasswordBody = z
  .strictObject({
    currentPassword: z.string().min(1, 'Enter your current password').max(128),
    newPassword: password,
    confirmPassword: z.string().min(1, 'Confirm your new password').max(128),
  })
  .refine(passwordsMatch('newPassword'), confirmMismatch('newPassword'))
  .refine((body) => body.newPassword !== body.currentPassword, {
    message: 'Choose a password different from your current one',
    path: ['newPassword'],
    when: bothPresent('currentPassword', 'newPassword'),
  });
