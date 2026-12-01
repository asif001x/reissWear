import { Resend } from 'resend';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { ApiError } from '../../lib/ApiError.js';

/**
 * Email delivery through the Resend API (ADR-023): the only email provider. There is no SMTP
 * transport and no fallback provider. Automated tests replace the Resend client with a
 * capturing test double through setEmailClientForTesting(); nothing else may call it.
 *
 * Nothing here logs the API key, a recipient address or a message body (bodies carry one-time
 * links): logs name the email type, the Resend message id and, on failure, the error's name,
 * HTTP status and message.
 */

let resendClient = null;
let testClient = null;
const pending = new Set();

export const isEmailConfigured = () => Boolean(testClient || env.RESEND_API_KEY);

/** Call before doing work that promises an email, so a misconfigured server fails clearly. */
export function assertEmailConfigured() {
  if (!isEmailConfigured()) {
    throw new ApiError(
      503,
      ERROR_CODES.EMAIL_NOT_CONFIGURED,
      'Email delivery is not available right now. Please try again later.',
    );
  }
}

function client() {
  if (testClient) return testClient;
  resendClient ??= new Resend(env.RESEND_API_KEY);
  return resendClient;
}

/** Display name from EMAIL_FROM ("Shop <no-reply@…>" → "Shop"), the fallback brand in emails. */
export const senderName = () => /^\s*"?([^"<]+?)"?\s*</.exec(env.EMAIL_FROM ?? '')?.[1] ?? 'Shop';

// Provider messages may quote an address (e.g. the sandbox's "only to your own email"
// error); logs never carry one.
const redactAddresses = (text) =>
  String(text ?? '').replace(/[^\s<>()"'`@]+@[^\s<>()"'`@]+/g, '[address]');

/** A failed delivery: what Resend said (addresses redacted), without the message. */
export class EmailDeliveryError extends Error {
  constructor({ name, message, statusCode }) {
    super(redactAddresses(message) || 'Email delivery failed');
    this.name = 'EmailDeliveryError';
    this.code = name ?? 'unknown_error';
    this.statusCode = statusCode ?? null;
  }
}

/**
 * Sends one email now and resolves with Resend's message id once the API accepted it.
 * Resend reports API errors in the response instead of throwing; both kinds of failure
 * (an error response, or a network error) reject with EmailDeliveryError.
 * @param {{ to: string, subject: string, html: string, text: string, idempotencyKey?: string }} message
 *   `idempotencyKey`: Resend sends at most one email per key (24 h), so a retried send of the
 *   same notification (e.g. one order's confirmation) is not delivered twice.
 * @returns {Promise<{ id: string | null }>}
 */
export async function sendEmail({ to, subject, html, text, idempotencyKey }) {
  assertEmailConfigured();
  let response;
  try {
    response = await client().emails.send(
      {
        from: env.EMAIL_FROM,
        to,
        subject,
        html,
        text,
        ...(env.EMAIL_REPLY_TO && { replyTo: env.EMAIL_REPLY_TO }),
      },
      idempotencyKey ? { idempotencyKey } : undefined,
    );
  } catch (err) {
    throw new EmailDeliveryError({ name: 'network_error', message: err?.message });
  }
  if (response?.error) throw new EmailDeliveryError(response.error);
  return { id: response?.data?.id ?? null };
}

/**
 * Sends after the HTTP response (CONVENTIONS.md §3.13: side effects must not break the main
 * operation, and auth endpoints must not leak account existence through response timing).
 * `message` is the message, or a function that builds it (it may read settings; returning
 * null sends nothing, e.g. a notification the Super Admin switched off). Never rejects:
 * failures are logged without the recipient or the body.
 * @param {string} kind email type (EMAIL_TYPES), for logs
 * @param {Parameters<typeof sendEmail>[0] | (() => Promise<Parameters<typeof sendEmail>[0] | null>)} message
 */
export function sendEmailInBackground(kind, message) {
  const task = Promise.resolve()
    .then(async () => {
      if (!isEmailConfigured()) {
        logger.warn({ email: kind }, 'Email not sent: RESEND_API_KEY is not set');
        return;
      }
      const built = typeof message === 'function' ? await message() : message;
      if (!built) return;
      const { id } = await sendEmail(built);
      logger.info({ email: kind, messageId: id }, 'Email sent');
    })
    .catch((err) =>
      logger.error(
        {
          email: kind,
          err: { name: err.name, code: err.code, statusCode: err.statusCode, message: err.message },
        },
        'Email delivery failed',
      ),
    )
    .finally(() => pending.delete(task));
  pending.add(task);
  return task;
}

/** Graceful shutdown (and tests): let in-flight deliveries finish. */
export const flushPendingEmails = () => Promise.allSettled([...pending]);

/**
 * TEST DOUBLE HOOK: automated tests only. `fakeClient` has the Resend client's shape
 * (`emails.send(payload, options) → { data, error }`); null restores the real client.
 */
export function setEmailClientForTesting(fakeClient) {
  testClient = fakeClient;
}
