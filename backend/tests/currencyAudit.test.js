import { describe, expect, it } from 'vitest';
import { STORE_CURRENCY } from '@shop/shared/constants/commerce';
import { Order } from '../src/modules/orders/order.model.js';
import { PaymentSubmission } from '../src/modules/payments/paymentSubmission.model.js';
import { Product } from '../src/modules/products/product.model.js';
import { currencyAudit } from '../src/scripts/currencyAudit.js';
import { sellableProduct, shippingMethod } from './helpers/commerce.js';
import { useTestDatabase } from './helpers/testDb.js';

useTestDatabase();

describe('store currency', () => {
  it('is BDT', () => {
    expect(STORE_CURRENCY).toBe('BDT');
  });
});

describe('currency:audit (read-only)', () => {
  it('separates historical USD orders from BDT ones and lists currency-less amounts', async () => {
    const product = await sellableProduct({ variants: [{ sku: 'A-1', price: 125000, stock: 3 }] });
    await shippingMethod();
    await Order.collection.insertMany([
      {
        orderNumber: 'ORD-1',
        idempotencyKey: 'key-1',
        status: 'delivered',
        totals: { currency: 'USD', grandTotal: 4300 },
      },
      {
        orderNumber: 'ORD-2',
        idempotencyKey: 'key-2',
        status: 'pending',
        totals: { currency: 'USD', grandTotal: 8100 },
      },
      {
        orderNumber: 'ORD-3',
        idempotencyKey: 'key-3',
        status: 'pending',
        totals: { currency: 'BDT', grandTotal: 131000 },
      },
    ]);
    await PaymentSubmission.collection.insertOne({ currency: 'USD', status: 'verified' });
    const ordersBefore = await Order.find({}).lean();
    const productBefore = await Product.findById(product._id).lean();

    const report = await currencyAudit();
    expect(report.storeCurrency).toBe('BDT');
    expect(report.orders).toEqual([
      { currency: 'BDT', orders: 1, open: 1, grandTotal: 131000, historical: false },
      { currency: 'USD', orders: 2, open: 1, grandTotal: 12400, historical: true },
    ]);
    expect(report.submissions).toEqual([{ currency: 'USD', status: 'verified', count: 1 }]);
    expect(report.unlabelled).toMatchObject({
      products: 1,
      variants: 1,
      minVariantPrice: 125000,
      maxVariantPrice: 125000,
    });
    expect(report.unlabelled.shippingMethods.map((m) => m.code)).toEqual(['standard']);

    // Nothing was converted or rewritten.
    expect(await Order.find({}).lean()).toEqual(ordersBefore);
    expect(await Product.findById(product._id).lean()).toEqual(productBefore);
  });
});
