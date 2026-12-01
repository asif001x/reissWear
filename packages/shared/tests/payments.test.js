import { describe, expect, it } from 'vitest';
import {
  PAYMENT_METHOD_KINDS,
  PAYMENT_STATUSES,
  customerMayCancel,
  mayShip,
  normalizeTransactionId,
  paymentKindOf,
} from '../src/constants/commerce.js';
import { PERMISSIONS as P } from '../src/constants/permissions.js';
import { SYSTEM_ROLES, SYSTEM_ROLE_PERMISSIONS } from '../src/constants/roles.js';
import { placeOrderBody } from '../src/schemas/commerce.js';
import {
  adminPaymentListQuery,
  paymentMethodCreateBody,
  paymentMethodUpdateBody,
  paymentRejectBody,
  paymentSubmissionBody,
} from '../src/schemas/payments.js';

const manual = (paymentStatus, status = 'pending') => ({
  status,
  paymentStatus,
  paymentDetails: { kind: PAYMENT_METHOD_KINDS.MANUAL },
});

describe('manual payment rules (Phase 8)', () => {
  it('normalises transaction ids', () => {
    expect(normalizeTransactionId(' 8n7a-6b5 c9d ')).toBe('8N7A6B5C9D');
    expect(normalizeTransactionId(undefined)).toBe('');
  });

  it('treats orders without payment details as cash on delivery', () => {
    expect(paymentKindOf({})).toBe(PAYMENT_METHOD_KINDS.CASH_ON_DELIVERY);
    expect(mayShip({ paymentStatus: PAYMENT_STATUSES.UNPAID })).toBe(true);
  });

  it('manual orders ship only when paid, and stop customer cancellation once money was sent', () => {
    expect(mayShip(manual(PAYMENT_STATUSES.UNPAID))).toBe(false);
    expect(mayShip(manual(PAYMENT_STATUSES.SUBMITTED))).toBe(false);
    expect(mayShip(manual(PAYMENT_STATUSES.PAID))).toBe(true);
    expect(customerMayCancel(manual(PAYMENT_STATUSES.UNPAID))).toBe(true);
    expect(customerMayCancel(manual(PAYMENT_STATUSES.REJECTED))).toBe(true);
    expect(customerMayCancel(manual(PAYMENT_STATUSES.SUBMITTED))).toBe(false);
    expect(customerMayCancel(manual(PAYMENT_STATUSES.PAID))).toBe(false);
    expect(customerMayCancel(manual(PAYMENT_STATUSES.UNPAID, 'processing'))).toBe(false);
  });

  it('submission body: strict, normalised, no amount or status', () => {
    expect(
      paymentSubmissionBody.parse({ transactionId: 'ab-12 cd34', senderPhone: '+8801712345678' }),
    ).toEqual({ transactionId: 'AB12CD34', senderPhone: '+8801712345678' });
    for (const bad of [
      { transactionId: 'abc' },
      { transactionId: 'AB12CD34!' },
      { transactionId: 'AB12CD34', amount: 1 },
      { transactionId: 'AB12CD34', status: 'verified' },
      { transactionId: 'AB12CD34', senderPhone: 'call me' },
    ]) {
      expect(paymentSubmissionBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('method bodies: lowercase codes, identifiable payments, strict fields', () => {
    expect(paymentMethodCreateBody.parse({ code: 'BKash', displayName: 'bKash' }).code).toBe(
      'bkash',
    );
    expect(
      paymentMethodCreateBody.safeParse({
        code: 'x',
        displayName: 'X pay',
      }).success,
    ).toBe(false);
    expect(
      paymentMethodCreateBody.safeParse({
        code: 'xpay',
        displayName: 'X pay',
        requireTransactionId: false,
        screenshotPolicy: 'optional',
      }).success,
    ).toBe(false);
    expect(paymentMethodUpdateBody.safeParse({}).success).toBe(false);
    expect(paymentMethodUpdateBody.safeParse({ kind: 'cash_on_delivery' }).success).toBe(false);
  });

  it('reject needs a reason; list filters are whitelisted', () => {
    expect(paymentRejectBody.safeParse({ reason: ' ' }).success).toBe(false);
    expect(adminPaymentListQuery.parse({ transactionId: 'ab-12' }).transactionId).toBe('AB12');
    expect(adminPaymentListQuery.safeParse({ sort: 'customer.email' }).success).toBe(false);
    expect(adminPaymentListQuery.safeParse({ from: '2026-12-02', to: '2026-12-01' }).success).toBe(
      false,
    );
  });

  it('place order accepts a payment method code only', () => {
    const base = {
      address: { addressId: '507f1f77bcf86cd799439011' },
      shippingMethod: 'standard',
      expectedTotal: 100,
    };
    expect(placeOrderBody.parse({ ...base, paymentMethod: 'BKASH' }).paymentMethod).toBe('bkash');
    expect(placeOrderBody.safeParse({ ...base, paymentStatus: 'paid' }).success).toBe(false);
    expect(placeOrderBody.safeParse({ ...base, paymentMethod: { $ne: 1 } }).success).toBe(false);
  });

  it('maps payment permissions without escalation', () => {
    const om = SYSTEM_ROLE_PERMISSIONS[SYSTEM_ROLES.ORDER_MANAGER];
    expect(om).toEqual(
      expect.arrayContaining([
        P.PAYMENT_READ,
        P.PAYMENT_VERIFY,
        P.PAYMENT_REJECT,
        P.PAYMENT_METHOD_READ,
      ]),
    );
    expect(om).not.toContain(P.PAYMENT_METHOD_UPDATE);
    const support = SYSTEM_ROLE_PERMISSIONS[SYSTEM_ROLES.SUPPORT];
    expect(support).toContain(P.PAYMENT_READ);
    expect(support).not.toContain(P.PAYMENT_VERIFY);
    expect(support).not.toContain(P.PAYMENT_REJECT);
    const catalog = SYSTEM_ROLE_PERMISSIONS[SYSTEM_ROLES.CATALOG_MANAGER];
    expect(catalog.some((p) => p.startsWith('payment'))).toBe(false);
    expect(SYSTEM_ROLE_PERMISSIONS[SYSTEM_ROLES.ADMIN]).toContain(P.PAYMENT_METHOD_DELETE);
  });
});
