import { z } from 'zod';
import { phone } from './account.js';
import { email, paginationQuery, searchText } from './common.js';

// Newsletter sign-ups (docs/API_DOCUMENTATION.md, `newsletterSubscribers`).

/**
 * A phone number as stored: only digits and a leading `+` (spaces, dashes, dots and brackets
 * removed), so "+880 1712-345678" and "+8801712345678" are the same subscriber.
 */
export const normalizePhone = (value) => value.replace(/[\s\-().]/g, '');

/**
 * POST /newsletter/subscribers: an email address (trimmed, lower-cased) or a phone number
 * (normalised), exactly one of them.
 */
export const newsletterSubscribeBody = z.union([
  z.strictObject({ email }),
  z.strictObject({ phone: phone.transform(normalizePhone) }),
]);

/** What the visitor typed → the request body: an `@` means an email address. */
export const toNewsletterBody = (contact) => {
  const value = String(contact ?? '').trim();
  return value.includes('@') ? { email: value } : { phone: value };
};

/** The sign-up form: one "email or phone" field, checked with the API's rules. */
export const newsletterSignupForm = z
  .strictObject({ contact: z.string().trim().min(1, 'Enter your email or phone number') })
  .superRefine(({ contact }, ctx) => {
    if (newsletterSubscribeBody.safeParse(toNewsletterBody(contact)).success) return;
    ctx.addIssue({
      code: 'custom',
      path: ['contact'],
      message: contact.includes('@')
        ? 'Enter a valid email address'
        : 'Enter a valid email address or phone number',
    });
  });

/** GET /admin/newsletter/subscribers: newest first; `q` matches part of the email or phone. */
export const newsletterSubscriberListQuery = paginationQuery.extend({
  q: searchText.optional(),
});
