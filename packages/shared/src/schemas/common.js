import { z } from 'zod';
import { COMMON_PASSWORDS } from '../constants/commonPasswords.js';
import { PAGINATION } from '../constants/pagination.js';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address').max(254));

/** A body that is just an email (newsletter, forgot-password, resend-verification). */
export const emailBody = z.strictObject({ email });

// Length + common-password policy, no composition rules (docs/SECURITY.md §2, NIST 800-63B).
// Not trimmed: spaces are valid password characters.
export const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .refine(
    (value) => !COMMON_PASSWORDS.has(value.toLowerCase()),
    'This password is too common. Choose something harder to guess',
  );

/** Single-use link token: 32 random bytes, base64url (43 characters). */
export const linkToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'This link is invalid');

export const paginationQuery = z.strictObject({
  page: z.coerce.number().int().min(1).default(PAGINATION.DEFAULT_PAGE),
  limit: z.coerce.number().int().min(1).max(PAGINATION.MAX_LIMIT).default(PAGINATION.DEFAULT_LIMIT),
});

/** Integer minor units (ADR-004): 1999 = 19.99. Never a float. */
export const money = z
  .number({ error: 'Enter an amount' })
  .int('Amounts are whole minor units (e.g. cents)')
  .min(0, 'Amounts cannot be negative')
  .max(100_000_000, 'Amount is too large');

/** Free-text search (`q`): trimmed, 1–100 characters. */
export const searchText = z.string().trim().min(1).max(100);
