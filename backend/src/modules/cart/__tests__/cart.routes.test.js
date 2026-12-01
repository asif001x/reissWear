import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { Product } from '../../products/product.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Cart } from '../cart.model.js';
import { ORIGIN, createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { sellableProduct, signedInCustomer } from '../../../../tests/helpers/commerce.js';

useTestDatabase();
const app = createTestApp();
const CART = '/api/v1/cart';

let customer;
let tee;
let hoodie;
beforeEach(async () => {
  customer = await signedInCustomer(app);
  tee = await sellableProduct({
    name: 'Organic Tee',
    variants: [{ sku: 'TEE-1', price: 2500, stock: 5 }],
  });
  hoodie = await sellableProduct({
    name: 'Hoodie',
    variants: [
      { sku: 'H-S', price: 6000, stock: 3, optionValues: { Size: 'S' } },
      { sku: 'H-M', price: 6500, stock: 0, optionValues: { Size: 'M' } },
      { sku: 'H-L', price: 6500, stock: 4, optionValues: { Size: 'L' }, status: 'inactive' },
    ],
  });
});

const add = (body, as = customer) => as.post(`${CART}/items`, body);
const cartOf = (res) => res.body.data.cart;

describe('access', () => {
  it('needs a signed-in customer; staff get 403', async () => {
    expect((await request(app).get(CART)).status).toBe(401);
    await seedSystemRoles();
    const staff = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPER_ADMIN });
    expect((await staff.get(CART)).status).toBe(403);
    expect(
      (await staff.post(`${CART}/items`, { slug: tee.slug, sku: 'TEE-1', quantity: 1 })).status,
    ).toBe(403);
  });

  it('a customer only ever sees and changes their own cart', async () => {
    await add({ slug: tee.slug, sku: 'TEE-1', quantity: 2 });
    const itemId = cartOf(await customer.get(CART)).items[0].id;
    const other = await signedInCustomer(app);
    expect(cartOf(await other.get(CART)).items).toEqual([]);
    // Another customer's line id is simply not in their cart.
    expect((await other.patch(`${CART}/items/${itemId}`, { quantity: 1 })).status).toBe(404);
    expect((await other.delete(`${CART}/items/${itemId}`)).status).toBe(404);
    expect(cartOf(await customer.get(CART)).items[0].quantity).toBe(2);
  });
});

describe('cart lines', () => {
  it('starts empty, adds items, merges the same variant and prices live', async () => {
    const empty = cartOf(await customer.get(CART));
    expect(empty).toMatchObject({ items: [], itemCount: 0, subtotal: 0, checkoutReady: false });

    expect((await add({ slug: tee.slug, sku: 'tee-1', quantity: 1 })).status).toBe(200);
    await add({ slug: hoodie.slug, sku: 'H-S', quantity: 1 });
    const res = await add({ slug: tee.slug, sku: 'TEE-1', quantity: 2 });
    const cart = cartOf(res);
    expect(cart.items).toHaveLength(2);
    expect(cart.items[0]).toMatchObject({
      slug: tee.slug,
      sku: 'TEE-1',
      name: 'Organic Tee',
      quantity: 3,
      unitPrice: 2500,
      lineTotal: 7500,
      available: true,
      maxQuantity: 5,
      issues: [],
    });
    expect(cart.items[1]).toMatchObject({
      sku: 'H-S',
      variantLabel: 'S',
      optionValues: { Size: 'S' },
    });
    expect(cart).toMatchObject({
      itemCount: 4,
      subtotal: 13500,
      currency: 'BDT',
      checkoutReady: true,
    });
    expect(await Cart.countDocuments()).toBe(1);
    // No internal fields or database ids other than the line id.
    expect(JSON.stringify(cart)).not.toMatch(/"_id"|variantId|"product"|seenPrice|costPrice/);
  });

  it('updates quantities within the stock, removes lines and clears the cart', async () => {
    const id = cartOf(await add({ slug: tee.slug, sku: 'TEE-1', quantity: 1 })).items[0].id;
    expect(
      cartOf(await customer.patch(`${CART}/items/${id}`, { quantity: 5 })).items[0].quantity,
    ).toBe(5);
    const tooMany = await customer.patch(`${CART}/items/${id}`, { quantity: 6 });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.code).toBe('INSUFFICIENT_STOCK');
    await add({ slug: hoodie.slug, sku: 'H-S', quantity: 1 });
    const removed = cartOf(await customer.delete(`${CART}/items/${id}`));
    expect(removed.items.map((i) => i.sku)).toEqual(['H-S']);
    expect(cartOf(await customer.delete(CART)).items).toEqual([]);
    expect((await customer.delete(`${CART}/items/${id}`)).status).toBe(404);
  });

  it('refuses what cannot be bought', async () => {
    const cases = [
      [{ slug: 'no-such-product', sku: 'TEE-1', quantity: 1 }, 404, 'PRODUCT_UNAVAILABLE'],
      [{ slug: tee.slug, sku: 'H-S', quantity: 1 }, 404, 'VARIANT_NOT_FOUND'], // SKU of another product
      [{ slug: hoodie.slug, sku: 'H-L', quantity: 1 }, 404, 'VARIANT_NOT_FOUND'], // inactive variant
      [{ slug: hoodie.slug, sku: 'H-M', quantity: 1 }, 409, 'INSUFFICIENT_STOCK'], // sold out
      [{ slug: tee.slug, sku: 'TEE-1', quantity: 6 }, 409, 'INSUFFICIENT_STOCK'],
      [{ slug: tee.slug, sku: 'TEE-1', quantity: 0 }, 400, 'VALIDATION_ERROR'],
      [{ slug: tee.slug, sku: 'TEE-1', quantity: 1.5 }, 400, 'VALIDATION_ERROR'],
      [{ slug: tee.slug, sku: 'TEE-1', quantity: 11 }, 400, 'VALIDATION_ERROR'],
      [{ slug: tee.slug, sku: 'TEE-1', quantity: -1 }, 400, 'VALIDATION_ERROR'],
      [{ slug: { $gt: '' }, sku: 'TEE-1', quantity: 1 }, 400, 'VALIDATION_ERROR'],
    ];
    for (const [body, status, code] of cases) {
      const res = await add(body);
      expect(res.status, JSON.stringify(body)).toBe(status);
      expect(res.body.error.code).toBe(code);
    }
    const hidden = await sellableProduct({
      name: 'Draft',
      status: 'draft',
      variants: [{ sku: 'D-1', price: 100, stock: 1 }],
    });
    const deleted = await sellableProduct({
      name: 'Gone',
      deletedAt: new Date(),
      variants: [{ sku: 'G-1', price: 100, stock: 1 }],
    });
    expect((await add({ slug: hidden.slug, sku: 'D-1', quantity: 1 })).status).toBe(404);
    expect((await add({ slug: deleted.slug, sku: 'G-1', quantity: 1 })).status).toBe(404);
    expect(await Cart.countDocuments({ 'items.0': { $exists: true } })).toBe(0);
  });

  it('cannot set prices, SKUs, snapshots or product ids', async () => {
    const res = await add({ slug: tee.slug, sku: 'TEE-1', quantity: 1, price: 1, unitPrice: 1 });
    expect(res.status).toBe(400);
    const tampered = await add({
      slug: tee.slug,
      sku: 'TEE-1',
      quantity: 1,
      productId: hoodie.id,
      name: 'Free',
    });
    expect(tampered.status).toBe(400);
    const id = cartOf(await add({ slug: tee.slug, sku: 'TEE-1', quantity: 1 })).items[0].id;
    const patch = await customer.patch(`${CART}/items/${id}`, {
      quantity: 1,
      sku: 'H-S',
      seenPrice: 1,
    });
    expect(patch.status).toBe(400);
    expect(cartOf(await customer.get(CART)).items[0]).toMatchObject({
      sku: 'TEE-1',
      unitPrice: 2500,
    });
  });

  it('enforces the per-line and per-cart limits', async () => {
    const big = await sellableProduct({
      name: 'Mug',
      variants: [{ sku: 'MUG', price: 900, stock: 100 }],
    });
    await add({ slug: big.slug, sku: 'MUG', quantity: 8 });
    const over = await add({ slug: big.slug, sku: 'MUG', quantity: 3 });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('CART_LIMIT_REACHED');
    for (let i = 0; i < 19; i += 1) {
      const p = await sellableProduct({
        name: `Item ${i}`,
        variants: [{ sku: `I-${i}`, price: 100, stock: 5 }],
      });
      await add({ slug: p.slug, sku: `I-${i}`, quantity: 1 });
    }
    const extra = await add({ slug: tee.slug, sku: 'TEE-1', quantity: 1 });
    expect(extra.status).toBe(409);
    expect(extra.body.error.code).toBe('CART_LIMIT_REACHED');
  });

  it('parallel adds of the same variant end in one line with the summed quantity', async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () => add({ slug: tee.slug, sku: 'TEE-1', quantity: 1 })),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    const cart = await Cart.findOne({ user: customer.userId }).lean();
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0].quantity).toBe(4);
  });
});

describe('revalidation', () => {
  it('flags price changes, stock drops and unavailable items, and blocks checkout', async () => {
    await add({ slug: tee.slug, sku: 'TEE-1', quantity: 4 });
    await add({ slug: hoodie.slug, sku: 'H-S', quantity: 2 });
    await Product.updateOne(
      { _id: tee._id, 'variants.sku': 'TEE-1' },
      { $set: { 'variants.$.price': 2800, 'variants.$.stock': 2 } },
    );
    await Product.updateOne({ _id: hoodie._id }, { $set: { status: 'archived' } });

    const cart = cartOf(await customer.get(CART));
    const [teeLine, hoodieLine] = cart.items;
    expect(teeLine.issues.map((i) => i.code).sort()).toEqual([
      'insufficient_stock',
      'price_changed',
    ]);
    expect(teeLine.issues.find((i) => i.code === 'price_changed')).toMatchObject({
      previousPrice: 2500,
      currentPrice: 2800,
    });
    expect(hoodieLine).toMatchObject({
      available: false,
      name: 'Hoodie',
      sku: 'H-S',
      lineTotal: 0,
    });
    expect(hoodieLine.issues[0].code).toBe('unavailable');
    expect(cart).toMatchObject({
      subtotal: 11200,
      hasBlockingIssues: true,
      hasPriceChanges: true,
      checkoutReady: false,
    });

    // An unavailable line can only be removed.
    const patch = await customer.patch(`${CART}/items/${hoodieLine.id}`, { quantity: 1 });
    expect(patch.status).toBe(409);
    expect(patch.body.error.code).toBe('PRODUCT_UNAVAILABLE');

    // Reviewing accepts the new price and lowers the quantity to the stock left.
    const reviewed = cartOf(await customer.post(`${CART}/revalidate`));
    expect(reviewed.adjusted).toEqual([{ sku: 'TEE-1', from: 4, to: 2 }]);
    expect(reviewed.items[0]).toMatchObject({ quantity: 2, unitPrice: 2800, issues: [] });
    expect(reviewed.checkoutReady).toBe(false); // the unavailable hoodie is still there
    await customer.delete(`${CART}/items/${hoodieLine.id}`);
    expect(cartOf(await customer.get(CART))).toMatchObject({ checkoutReady: true, subtotal: 5600 });
  });
});

describe('guest bag', () => {
  it('prices a guest bag without a session and stores nothing', async () => {
    const res = await request(app)
      .post(`${CART}/price`)
      .set('Origin', ORIGIN)
      .send({
        items: [
          { slug: tee.slug, sku: 'TEE-1', quantity: 2 },
          { slug: hoodie.slug, sku: 'H-M', quantity: 1 },
          { slug: 'gone', sku: 'X', quantity: 1 },
        ],
      });
    expect(res.status).toBe(200);
    const cart = cartOf(res);
    expect(cart.items.map((i) => [i.sku, i.lineTotal, i.issues.map((x) => x.code)])).toEqual([
      ['TEE-1', 5000, []],
      ['H-M', 0, ['out_of_stock']],
      ['X', 0, ['unavailable']],
    ]);
    expect(cart.subtotal).toBe(5000);
    expect(await Cart.countDocuments()).toBe(0);
    const bad = await request(app)
      .post(`${CART}/price`)
      .set('Origin', ORIGIN)
      .send({ items: [{ slug: tee.slug, sku: 'TEE-1', quantity: 1, price: 1 }] });
    expect(bad.status).toBe(400);
  });

  it('merges a guest bag after sign-in, skipping or capping what cannot be bought', async () => {
    await add({ slug: tee.slug, sku: 'TEE-1', quantity: 3 });
    const res = await customer.post(`${CART}/merge`, {
      items: [
        { slug: tee.slug, sku: 'TEE-1', quantity: 4 },
        { slug: hoodie.slug, sku: 'H-S', quantity: 1 },
        { slug: hoodie.slug, sku: 'H-M', quantity: 1 },
        { slug: 'gone', sku: 'X', quantity: 1 },
      ],
    });
    const cart = cartOf(res);
    expect(cart.items.map((i) => [i.sku, i.quantity])).toEqual([
      ['TEE-1', 5],
      ['H-S', 1],
    ]);
    expect(cart.merge).toEqual({
      skipped: [
        { slug: hoodie.slug, sku: 'H-M' },
        { slug: 'gone', sku: 'X' },
      ],
      reduced: [{ sku: 'TEE-1', requested: 7, quantity: 5 }],
    });
  });
});
