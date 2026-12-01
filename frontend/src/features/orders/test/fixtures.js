// TEST FIXTURES only. Shapes follow the order DTOs (backend orders.dto.js).

export const orderFixture = (extra = {}) => ({
  orderNumber: 'ORD-261129-7KX2QZ',
  status: 'pending',
  paymentStatus: 'unpaid',
  paymentMethod: 'cod',
  placedAt: '2026-11-29T10:00:00.000Z',
  items: [
    {
      slug: 'organic-tee',
      sku: 'ORGANIC-TEE-1',
      name: 'Organic Tee',
      variantLabel: '',
      optionValues: {},
      image: null,
      unitPrice: 3800,
      compareAtPrice: null,
      quantity: 2,
      lineTotal: 7600,
    },
  ],
  itemCount: 2,
  shippingAddress: {
    fullName: 'Ada Lovelace',
    phone: '+44 20 7946 0958',
    line1: '12 St James Square',
    line2: null,
    area: null,
    city: 'London',
    state: 'Greater London',
    postalCode: 'SW1Y 4JH',
    country: 'GB',
  },
  deliveryInstructions: '',
  shippingMethod: {
    code: 'standard',
    name: 'Standard',
    description: '',
    fee: 500,
    estimatedDaysMin: 3,
    estimatedDaysMax: 5,
  },
  totals: {
    currency: 'BDT',
    subtotal: 7600,
    discountTotal: 0,
    taxTotal: 0,
    shippingTotal: 500,
    grandTotal: 8100,
  },
  customerNote: '',
  statusHistory: [{ from: null, to: 'pending', by: 'customer', at: '2026-11-29T10:00:00.000Z' }],
  cancellation: null,
  canCancel: true,
  ...extra,
});

export const orderSummaryFixture = (extra = {}) => ({
  orderNumber: 'ORD-261129-7KX2QZ',
  status: 'pending',
  paymentStatus: 'unpaid',
  placedAt: '2026-11-29T10:00:00.000Z',
  itemCount: 2,
  grandTotal: 8100,
  currency: 'BDT',
  preview: [{ name: 'Organic Tee', image: null }],
  ...extra,
});

/** Admin detail of the same order. */
export const adminOrderFixture = (extra = {}) => {
  const { canCancel, statusHistory, cancellation, ...base } = orderFixture();
  void canCancel;
  void statusHistory;
  void cancellation;
  return {
    ...base,
    id: 'o0000000000000000000000a',
    customer: {
      id: 'c1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+44 20 7946 0958',
    },
    payment: { paidAt: null, recordedBy: null, note: '' },
    updatedAt: '2026-11-29T10:00:00.000Z',
    items: base.items.map((i) => ({ ...i, productId: 'p1', variantId: 'v1' })),
    customerNote: 'Ring twice',
    statusHistory: [
      {
        from: null,
        to: 'pending',
        actorType: 'customer',
        actor: { id: 'c1', name: 'Ada Lovelace', email: null },
        note: '',
        at: '2026-11-29T10:00:00.000Z',
      },
    ],
    cancellation: null,
    inventoryRestoredAt: null,
    internalNotes: [],
    actions: { transitions: ['confirmed'], canCancel: true, canRecordPayment: false },
    ...extra,
  };
};

export const adminOrderSummaryFixture = (extra = {}) => ({
  id: 'o0000000000000000000000a',
  orderNumber: 'ORD-261129-7KX2QZ',
  customer: { name: 'Ada Lovelace', email: 'ada@example.com' },
  status: 'pending',
  paymentStatus: 'unpaid',
  paymentMethod: 'cod',
  placedAt: '2026-11-29T10:00:00.000Z',
  itemCount: 2,
  grandTotal: 8100,
  currency: 'BDT',
  shippingMethod: 'Standard',
  ...extra,
});
