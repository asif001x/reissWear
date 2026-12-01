import { z } from 'zod';
import {
  PAYMENT_ACCOUNT_TYPES,
  PAYMENT_LIMITS,
  PAYMENT_METHOD_STATUSES,
  PAYMENT_SUBMISSION_STATUSES,
  SCREENSHOT_POLICIES,
  TRANSACTION_ID_PATTERN,
  normalizeTransactionId,
} from '../constants/commerce.js';
import { phone } from './account.js';
import { orderNumber } from './commerce.js';
import { objectId, paginationQuery } from './common.js';

// Manual payment contracts (Phase 8, docs/API_DOCUMENTATION.md §8.4 and §10.4). The customer
// names an order and types what their wallet app showed them; the amount, method snapshot and
// every status are decided by the server. Strict objects: unknown keys are rejected.

const text = (max, label = 'This field') =>
  z.string().trim().max(max, `${label} must be at most ${max} characters`);

/** Lowercase slug, e.g. `bkash`, `nagad`, `sslcommerz-manual`. */
export const paymentMethodCode = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Codes are at least 2 characters')
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and hyphens');

export const transactionId = z
  .string({ error: 'Enter the transaction ID' })
  .transform(normalizeTransactionId)
  .pipe(
    z
      .string()
      .min(
        PAYMENT_LIMITS.TRANSACTION_ID_MIN,
        `Transaction IDs are at least ${PAYMENT_LIMITS.TRANSACTION_ID_MIN} characters`,
      )
      .max(
        PAYMENT_LIMITS.TRANSACTION_ID_MAX,
        `Transaction IDs are at most ${PAYMENT_LIMITS.TRANSACTION_ID_MAX} characters`,
      )
      .regex(TRANSACTION_ID_PATTERN, 'Use only the letters and numbers of the transaction ID'),
  );

// ---------------------------------------------------------------------------------------------
// Customer

export const paymentSubmissionParams = z.strictObject({ orderNumber, submissionId: objectId });

/**
 * POST /orders/:orderNumber/payments (multipart: these text fields + optional `file`).
 * Which fields are required depends on the method's configuration and is checked by the server.
 * There is no amount field: the amount is the order's total.
 */
export const paymentSubmissionBody = z.strictObject({
  transactionId: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? undefined : v))
    .pipe(transactionId.optional()),
  senderPhone: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined)
    .pipe(phone.optional()),
  reference: text(PAYMENT_LIMITS.REFERENCE_MAX, 'Reference').optional(),
});

// ---------------------------------------------------------------------------------------------
// Admin: payment submissions

export const paymentIdParams = z.strictObject({ paymentId: objectId });

const day = z.iso.date('Use a date like 2026-11-29');

export const ADMIN_PAYMENT_SORTS = Object.freeze([
  '-submittedAt',
  'submittedAt',
  '-amount',
  'amount',
]);

export const adminPaymentListQuery = paginationQuery
  .extend({
    status: z.enum(Object.values(PAYMENT_SUBMISSION_STATUSES)).optional(),
    method: z.string().trim().toLowerCase().max(40).optional(),
    from: day.optional(),
    to: day.optional(),
    transactionId: z
      .string()
      .transform(normalizeTransactionId)
      .pipe(z.string().min(1).max(PAYMENT_LIMITS.TRANSACTION_ID_MAX))
      .optional(),
    orderNumber: z.string().trim().toUpperCase().min(1).max(20).optional(),
    email: z.string().trim().toLowerCase().min(1).max(254).optional(),
    name: z.string().trim().min(1).max(100).optional(),
    sort: z.enum(ADMIN_PAYMENT_SORTS).default('-submittedAt'),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: '"From" must not be after "to"',
    path: ['from'],
  });

export const paymentApproveBody = z.strictObject({
  note: text(300, 'Note').optional(),
});

export const paymentRejectBody = z.strictObject({
  reason: text(PAYMENT_LIMITS.REJECTION_REASON_MAX, 'Reason').min(
    3,
    'Tell the customer what was wrong (at least 3 characters)',
  ),
});

// ---------------------------------------------------------------------------------------------
// Admin: payment methods

export const paymentMethodIdParams = z.strictObject({ methodId: objectId });

const accountNumber = z
  .string()
  .trim()
  .max(PAYMENT_LIMITS.ACCOUNT_NUMBER_MAX, 'Account numbers are at most 40 characters');

const methodFields = {
  displayName: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
  description: text(200, 'Description').optional(),
  instructions: text(PAYMENT_LIMITS.INSTRUCTIONS_MAX, 'Instructions').optional(),
  accountNumber: accountNumber.optional(),
  accountName: text(100, 'Account name').optional(),
  accountType: z.enum(Object.values(PAYMENT_ACCOUNT_TYPES)).nullable().optional(),
  logoId: objectId.nullable().optional(),
  requireTransactionId: z.boolean().optional(),
  requireSenderPhone: z.boolean().optional(),
  screenshotPolicy: z.enum(Object.values(SCREENSHOT_POLICIES)).optional(),
  status: z.enum(Object.values(PAYMENT_METHOD_STATUSES)).optional(),
};

/** Staff can always identify a payment: a transaction id or a screenshot is required. */
const identifiable = (body, ctx) => {
  if (
    body.requireTransactionId === false &&
    body.screenshotPolicy !== SCREENSHOT_POLICIES.REQUIRED
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['screenshotPolicy'],
      message: 'Without a required transaction ID, a screenshot must be required',
    });
  }
};

/** New methods are always manual (cash on delivery exists once, with code `cod`). */
export const paymentMethodCreateBody = z
  .strictObject({ code: paymentMethodCode, ...methodFields })
  .superRefine(identifiable);

export const paymentMethodUpdateBody = z
  .strictObject(methodFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Change at least one field');

export const paymentMethodOrderBody = z.strictObject({
  methodIds: z
    .array(objectId)
    .min(1)
    .max(PAYMENT_LIMITS.MAX_METHODS)
    .refine((ids) => new Set(ids).size === ids.length, 'Each method may appear only once'),
});
