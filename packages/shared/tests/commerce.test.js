import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_CANCELLABLE_STATUSES,
  ORDER_NUMBER_PATTERN,
  ORDER_STATUSES as S,
  ORDER_TRANSITIONS,
  STAFF_CANCELLABLE_STATUSES,
  canTransition,
  shippingFee,
} from '../src/constants/commerce.js';
import { PERMISSIONS as P } from '../src/constants/permissions.js';
import { SYSTEM_ROLES, SYSTEM_ROLE_PERMISSIONS } from '../src/constants/roles.js';
import { addressBody } from '../src/schemas/account.js';
import {
  adminOrderListQuery,
  cartItemBody,
  checkoutAddress,
  orderStatusBody,
  placeOrderBody,
  shippingMethodCreateBody,
} from '../src/schemas/commerce.js';

const address = {
  fullName: 'Ada',
  phone: '+880 1712 345678',
  line1: 'House 4, Road 7',
  city: 'Dhaka',
  state: 'Dhaka Division',
  country: 'bd',
};

describe('order state machine', () => {
  it('only moves forward, and final states have no way out', () => {
    expect(canTransition(S.PENDING, S.CONFIRMED)).toBe(true);
    expect(canTransition(S.SHIPPED, S.DELIVERED)).toBe(true);
    expect(canTransition(S.PENDING, S.SHIPPED)).toBe(false);
    expect(canTransition(S.DELIVERED, S.PROCESSING)).toBe(false);
    expect(canTransition(S.CANCELLED, S.PENDING)).toBe(false);
    expect(ORDER_TRANSITIONS[S.DELIVERED]).toEqual([]);
    expect(ORDER_TRANSITIONS[S.CANCELLED]).toEqual([]);
    // Cancelling is a separate action, never a plain transition.
    for (const next of Object.values(ORDER_TRANSITIONS)) expect(next).not.toContain(S.CANCELLED);
  });

  it('customers may cancel less than staff, and nobody after shipping', () => {
    expect(CUSTOMER_CANCELLABLE_STATUSES).toEqual([S.PENDING, S.CONFIRMED]);
    expect(STAFF_CANCELLABLE_STATUSES).toEqual([S.PENDING, S.CONFIRMED, S.PROCESSING]);
    expect(STAFF_CANCELLABLE_STATUSES).not.toContain(S.SHIPPED);
  });

  it('order numbers are dated and use an unambiguous alphabet', () => {
    expect(ORDER_NUMBER_PATTERN.test('ORD-261129-7KX2QZ')).toBe(true);
    expect(ORDER_NUMBER_PATTERN.test('ORD-261129-0OI1L2')).toBe(false);
    expect(ORDER_NUMBER_PATTERN.test('ORD-2611-ABCDEF')).toBe(false);
  });
});

describe('shipping fee', () => {
  it('is the flat fee, or free from the threshold', () => {
    expect(shippingFee({ fee: 500, freeOverAmount: null }, 100_000)).toBe(500);
    expect(shippingFee({ fee: 500, freeOverAmount: 5000 }, 4999)).toBe(500);
    expect(shippingFee({ fee: 500, freeOverAmount: 5000 }, 5000)).toBe(0);
  });
});

describe('commerce schemas', () => {
  it('cart lines name a product and variant, never a price', () => {
    expect(cartItemBody.parse({ slug: 'tee', sku: 'tee-1', quantity: '2' })).toEqual({
      slug: 'tee',
      sku: 'TEE-1',
      quantity: 2,
    });
    expect(cartItemBody.safeParse({ slug: 'tee', sku: 'T', quantity: 1, price: 1 }).success).toBe(
      false,
    );
    expect(cartItemBody.safeParse({ slug: 'tee', sku: 'T', quantity: 11 }).success).toBe(false);
  });

  it('addresses are not tied to one country; area and postal code are optional', () => {
    expect(addressBody.parse(address)).toMatchObject({ country: 'BD' });
    expect(addressBody.parse({ ...address, postalCode: '' }).postalCode).toBeNull();
    expect(
      checkoutAddress.parse({ ...address, area: 'Gulshan', postalCode: '1212' }),
    ).toMatchObject({
      area: 'Gulshan',
      postalCode: '1212',
    });
    expect(checkoutAddress.parse({ addressId: 'a'.repeat(24) })).toEqual({
      addressId: 'a'.repeat(24),
    });
    expect(checkoutAddress.safeParse({ addressId: 'a'.repeat(24), city: 'X' }).success).toBe(false);
  });

  it('placing an order sends choices and the reviewed total, nothing server-owned', () => {
    const body = { address, shippingMethod: 'standard', expectedTotal: 1000 };
    expect(placeOrderBody.safeParse(body).success).toBe(true);
    for (const extra of [{ status: 'paid' }, { subtotal: 1 }, { paymentStatus: 'paid' }]) {
      expect(placeOrderBody.safeParse({ ...body, ...extra }).success).toBe(false);
    }
    expect(placeOrderBody.safeParse({ ...body, expectedTotal: 10.5 }).success).toBe(false);
  });

  it('staff status changes cannot jump to pending or cancelled', () => {
    expect(orderStatusBody.safeParse({ status: 'shipped' }).success).toBe(true);
    expect(orderStatusBody.safeParse({ status: 'cancelled' }).success).toBe(false);
    expect(orderStatusBody.safeParse({ status: 'pending' }).success).toBe(false);
  });

  it('admin order filters and shipping methods are validated', () => {
    expect(adminOrderListQuery.safeParse({ from: '2026-02-01', to: '2026-01-01' }).success).toBe(
      false,
    );
    expect(adminOrderListQuery.parse({}).sort).toBe('-placedAt');
    expect(
      shippingMethodCreateBody.safeParse({
        code: 'std',
        name: 'Std',
        fee: 100,
        estimatedDaysMin: 3,
        estimatedDaysMax: 1,
      }).success,
    ).toBe(false);
  });
});

describe('order permissions', () => {
  it('support reads and annotates orders but cannot change or cancel them', () => {
    const support = SYSTEM_ROLE_PERMISSIONS[SYSTEM_ROLES.SUPPORT];
    expect(support).toEqual(expect.arrayContaining([P.ORDER_READ, P.ORDER_NOTE]));
    expect(support).not.toContain(P.ORDER_UPDATE);
    expect(support).not.toContain(P.ORDER_CANCEL);
    const manager = SYSTEM_ROLE_PERMISSIONS[SYSTEM_ROLES.ORDER_MANAGER];
    expect(manager).toEqual(expect.arrayContaining([P.ORDER_UPDATE, P.ORDER_CANCEL, P.ORDER_NOTE]));
    expect(
      SYSTEM_ROLE_PERMISSIONS[SYSTEM_ROLES.CATALOG_MANAGER].some((p) => p.startsWith('order:')),
    ).toBe(false);
  });
});
