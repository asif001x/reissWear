import { describe, expect, it } from 'vitest';
import {
  courierAddressLine,
  courierCodAmount,
  courierProblems,
  normalizeBdMobile,
  steadfastStatusLabel,
} from '../src/constants/courier.js';
import { courierBulkBody, steadfastWebhookBody } from '../src/schemas/courier.js';

const order = (extra = {}) => ({
  status: 'processing',
  paymentStatus: 'unpaid',
  paymentDetails: { kind: 'cash_on_delivery' },
  totals: { currency: 'BDT', grandTotal: 300000, shippingTotal: 6000 },
  shippingAddress: {
    fullName: 'Rahim',
    phone: '01712345678',
    line1: 'House 1',
    city: 'Dhaka',
    country: 'BD',
  },
  customer: { phone: null },
  items: [{ quantity: 1 }],
  ...extra,
});

describe('normalizeBdMobile', () => {
  it('accepts Bangladeshi mobiles in any common form', () => {
    for (const v of [
      '01712345678',
      '+8801712345678',
      '8801712345678',
      '+880 1712-345678',
      '017 1234 5678',
    ]) {
      expect(normalizeBdMobile(v)).toBe('01712345678');
    }
  });
  it('rejects landlines, wrong lengths and other operators', () => {
    for (const v of ['0171234567', '021234567', '01212345678', '+441712345678', '', null]) {
      expect(normalizeBdMobile(v)).toBeNull();
    }
  });
});

describe('courierAddressLine', () => {
  it('joins the address once, with the postcode', () => {
    expect(
      courierAddressLine({
        line1: 'House 1',
        line2: '',
        area: 'Dhanmondi',
        city: 'Dhaka',
        state: 'dhaka',
        postalCode: '1205',
      }),
    ).toBe('House 1, Dhanmondi, Dhaka 1205');
  });
});

describe('courierCodAmount', () => {
  it('paid: 0; unpaid: the total (delivery charge included once); part-paid: the rest', () => {
    expect(courierCodAmount(order({ paymentStatus: 'paid' }))).toBe(0);
    expect(courierCodAmount(order())).toBe(300000);
    expect(courierCodAmount(order(), 100000)).toBe(200000);
    expect(courierCodAmount(order(), 999999)).toBe(0);
  });
});

describe('courierProblems', () => {
  it('none for a ready order', () => {
    expect(courierProblems(order(), 300000)).toEqual([]);
  });
  it('names each problem', () => {
    const codes = courierProblems(
      order({
        status: 'pending',
        paymentDetails: { kind: 'manual' },
        totals: { currency: 'USD', grandTotal: 1 },
        shippingAddress: { fullName: '', phone: 'x', line1: '', country: 'GB' },
        items: [],
      }),
      150,
    ).map((p) => p.code);
    expect(codes).toEqual([
      'order_status',
      'payment_unverified',
      'currency',
      'cod_amount',
      'country',
      'name',
      'phone',
      'address',
      'items',
    ]);
  });
});

describe('courier schemas and labels', () => {
  it('webhook body: a consignment id; other fields are ignored', () => {
    expect(steadfastWebhookBody.safeParse({ consignment_id: 12, status: 'x' }).success).toBe(true);
    expect(steadfastWebhookBody.safeParse({ consignment_id: '12' }).success).toBe(true);
    expect(steadfastWebhookBody.safeParse({ consignment_id: '1;2' }).success).toBe(false);
    expect(steadfastWebhookBody.safeParse({}).success).toBe(false);
  });
  it('bulk body: 1–100 distinct ids', () => {
    expect(courierBulkBody.safeParse({ orderIds: [] }).success).toBe(false);
    expect(courierBulkBody.safeParse({ orderIds: ['a'.repeat(24)] }).success).toBe(true);
  });
  it('unknown statuses are shown as reported', () => {
    expect(steadfastStatusLabel('partial_delivered')).toBe('Partially delivered');
    expect(steadfastStatusLabel('lost_in_space')).toBe('Other (lost_in_space)');
  });
});
