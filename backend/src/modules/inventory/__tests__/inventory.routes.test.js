import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { Product } from '../../products/product.model.js';
import { Role } from '../../roles/role.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { InventoryMovement } from '../inventoryMovement.model.js';
import { ORIGIN, createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { objectIdLike } from '../../../../tests/helpers/catalogue.js';

useTestDatabase();
const app = createTestApp();
const ADJUST = '/api/v1/admin/inventory/adjust';

let staff;
let product;
let variant;
beforeEach(async () => {
  await seedSystemRoles();
  staff = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
  product = (await staff.post('/api/v1/admin/products', { name: 'Organic Tee' })).body.data.product;
  variant = (
    await staff.post(`/api/v1/admin/products/${product.id}/variants`, {
      sku: 'TEE',
      price: 1000,
      initialStock: 5,
    })
  ).body.data.variant;
});

const adjust = (body, { key = randomUUID(), as = staff } = {}) =>
  as
    .post(ADJUST, { productId: product.id, variantId: variant.id, ...body })
    .set('Idempotency-Key', key);
const stock = async () => (await Product.findById(product.id)).variants.id(variant.id).stock;

describe('POST /admin/inventory/adjust', () => {
  it('applies a change atomically with a movement and an audit entry', async () => {
    const res = await adjust({ delta: 10, reason: 'restock', note: 'Supplier delivery' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      replayed: false,
      variant: { id: variant.id, sku: 'TEE', stock: 15, stockStatus: 'in_stock' },
      movement: {
        delta: 10,
        stockBefore: 5,
        stockAfter: 15,
        reason: 'restock',
        note: 'Supplier delivery',
        reference: { type: 'manual', id: null },
      },
    });
    const doc = await Product.findById(product.id);
    expect(doc.totalStock).toBe(15);
    expect(await InventoryMovement.countDocuments({ reason: 'restock' })).toBe(1);
    const entry = await AuditLog.findOne({ action: 'inventory.adjusted' });
    expect(entry).toMatchObject({ targetType: 'product' });
    expect(entry.metadata).toMatchObject({ sku: 'TEE', delta: 10, stockBefore: 5, stockAfter: 15 });

    const damaged = await adjust({ delta: -3, reason: 'damaged' });
    expect(damaged.body.data.variant.stock).toBe(12);
  });

  it('setTo records a count as the difference', async () => {
    const res = await adjust({ setTo: 2, reason: 'correction' });
    expect(res.body.data.movement).toMatchObject({ delta: -3, stockAfter: 2 });
    const same = await adjust({ setTo: 2, reason: 'correction' });
    expect(same.status).toBe(400);
    expect(same.body.error.details[0].message).toMatch(/already 2/);
    const wrongDirection = await adjust({ setTo: 1, reason: 'restock' });
    expect(wrongDirection.status).toBe(400);
    expect(wrongDirection.body.error.details[0].path).toBe('body.reason');
  });

  it('never lets stock go below zero', async () => {
    const res = await adjust({ delta: -6, reason: 'lost' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', details: { stock: 5 } });
    expect(await stock()).toBe(5);
    expect(await InventoryMovement.countDocuments({ reason: 'lost' })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'inventory.adjusted' })).toBe(0);
  });

  it('validates the request', async () => {
    for (const body of [
      { delta: 0, reason: 'correction' },
      { delta: 1.5, reason: 'restock' },
      { delta: 2, setTo: 3, reason: 'correction' },
      { reason: 'correction' },
      { delta: 5, reason: 'sale' }, // system reasons are not for staff
      { delta: -1, reason: 'restock' },
      { delta: 1, reason: 'damaged' },
      { setTo: -1, reason: 'correction' },
      { delta: 1, reason: 'restock', stockAfter: 99 },
    ]) {
      expect((await adjust(body)).status, JSON.stringify(body)).toBe(400);
    }
    const unknownVariant = await adjust({ variantId: objectIdLike, delta: 1, reason: 'restock' });
    expect(unknownVariant.body.error.code).toBe('VARIANT_NOT_FOUND');
    await Product.updateOne({ _id: product.id }, { deletedAt: new Date() });
    expect((await adjust({ delta: 1, reason: 'restock' })).body.error.code).toBe(
      'PRODUCT_NOT_FOUND',
    );
  });

  it('concurrent adjustments are serialised: exactly the available stock is removed', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => adjust({ delta: -1, reason: 'damaged' })),
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(5);
    expect(statuses.filter((s) => s === 409)).toHaveLength(5);
    expect(await stock()).toBe(0);
    expect((await Product.findById(product.id)).totalStock).toBe(0);
    const after = (await InventoryMovement.find({ reason: 'damaged' })).map((m) => m.stockAfter);
    expect(after.sort()).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('Idempotency-Key', () => {
  it('is required', async () => {
    const res = await staff.post(ADJUST, {
      productId: product.id,
      variantId: variant.id,
      delta: 1,
      reason: 'restock',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('headers.idempotency-key');
    expect((await adjust({ delta: 1, reason: 'restock' }, { key: 'not-a-uuid' })).status).toBe(400);
  });

  it('a retry returns the first result instead of applying it twice', async () => {
    const key = randomUUID();
    const first = await adjust({ delta: 4, reason: 'restock' }, { key });
    const retry = await adjust({ delta: 4, reason: 'restock' }, { key });
    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body.data.replayed).toBe(true);
    expect(retry.body.data.movement.id).toBe(first.body.data.movement.id);
    expect(await stock()).toBe(9);
    expect(await InventoryMovement.countDocuments({ reason: 'restock' })).toBe(1);
  });

  it('simultaneous requests with one key apply once', async () => {
    const key = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 4 }, () => adjust({ delta: 2, reason: 'restock' }, { key })),
    );
    expect(results.every((r) => [200, 201].includes(r.status))).toBe(true);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await stock()).toBe(7);
  });

  it('reusing a key for a different request, or by someone else, is a conflict', async () => {
    const key = randomUUID();
    await adjust({ delta: 1, reason: 'restock' }, { key });
    const different = await adjust({ delta: 2, reason: 'restock' }, { key });
    expect(different.status).toBe(409);
    expect(different.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    const other = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
    expect((await adjust({ delta: 1, reason: 'restock' }, { key, as: other })).status).toBe(409);
    expect(await stock()).toBe(6);
  });
});

describe('GET /admin/inventory and /admin/inventory/movements', () => {
  beforeEach(async () => {
    const hoodie = (
      await staff.post('/api/v1/admin/products', { name: 'Hoodie', type: 'variable' })
    ).body.data.product;
    await staff.patch(`/api/v1/admin/products/${hoodie.id}`, {
      options: [{ name: 'Size', values: ['S', 'M', 'L'] }],
    });
    const add = (sku, Size, initialStock) =>
      staff.post(`/api/v1/admin/products/${hoodie.id}/variants`, {
        sku,
        price: 5000,
        optionValues: { Size },
        initialStock,
      });
    await add('HOOD-S', 'S', 0);
    await add('HOOD-M', 'M', 3);
    await add('HOOD-L', 'L', 40);
  });

  it('lists variants lowest stock first, with stock filters and SKU search', async () => {
    const list = async (query = '') =>
      (await staff.get(`/api/v1/admin/inventory?${query}`)).body.data.map((r) => [r.sku, r.stock]);
    expect(await list()).toEqual([
      ['HOOD-S', 0],
      ['HOOD-M', 3],
      ['TEE', 5],
      ['HOOD-L', 40],
    ]);
    expect(await list('stock=out')).toEqual([['HOOD-S', 0]]);
    expect(await list('stock=low')).toEqual([
      ['HOOD-M', 3],
      ['TEE', 5],
    ]);
    expect(await list('stock=in&limit=1&page=2')).toEqual([['TEE', 5]]);
    expect(await list('q=hood-m')).toEqual([['HOOD-M', 3]]);
    expect(await list('q=hoodie')).toHaveLength(3);
    const row = (await staff.get('/api/v1/admin/inventory?q=TEE')).body.data[0];
    expect(row).toMatchObject({
      productId: product.id,
      productName: 'Organic Tee',
      variantId: variant.id,
      stockStatus: 'low_stock',
      optionValues: {},
    });
    const meta = (await staff.get('/api/v1/admin/inventory?limit=2')).body.meta;
    expect(meta).toMatchObject({ total: 4, totalPages: 2, hasNextPage: true });
  });

  it('shows the stock history newest first, with who did it', async () => {
    await adjust({ delta: 2, reason: 'restock' });
    await adjust({ delta: -1, reason: 'damaged', note: 'Torn seam' });
    const res = await staff.get(
      `/api/v1/admin/inventory/movements?productId=${product.id}&variantId=${variant.id}`,
    );
    expect(res.body.data.map((m) => [m.reason, m.delta, m.stockAfter])).toEqual([
      ['damaged', -1, 6],
      ['restock', 2, 7],
      ['initial', 5, 5],
    ]);
    expect(res.body.data[0]).toMatchObject({
      productName: 'Organic Tee',
      note: 'Torn seam',
      actor: { id: staff.userId.toString() },
    });
    expect(res.body.data[0].actor.email).toMatch(/@example\.com$/);
    const reasons = await staff.get('/api/v1/admin/inventory/movements?reason=initial');
    expect(reasons.body.meta.total).toBe(3);
    expect(
      (await staff.get(`/api/v1/admin/inventory/movements?variantId=${variant.id}`)).status,
    ).toBe(400);
  });

  it('movements are append-only', async () => {
    await expect(InventoryMovement.updateOne({}, { delta: 100 })).rejects.toThrow(/append-only/);
    await expect(InventoryMovement.deleteMany({})).rejects.toThrow(/append-only/);
  });
});

describe('authorization', () => {
  it('reading needs inventory:read; adjusting needs inventory:update', async () => {
    expect((await request(app).get('/api/v1/admin/inventory')).status).toBe(401);
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    expect((await support.get('/api/v1/admin/inventory')).status).toBe(403);
    // Order managers can see stock but not change it.
    const orders = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ORDER_MANAGER });
    expect((await orders.get('/api/v1/admin/inventory')).status).toBe(200);
    expect((await orders.get('/api/v1/admin/inventory/movements')).status).toBe(200);
    expect((await adjust({ delta: 1, reason: 'restock' }, { as: orders })).status).toBe(403);
    await Role.create({
      name: 'Editor',
      slug: 'editor',
      permissions: [P.PRODUCT_READ, P.PRODUCT_UPDATE],
    });
    const editor = await signedInAccount(app, { roleSlug: 'editor' });
    expect((await adjust({ delta: 1, reason: 'restock' }, { as: editor })).status).toBe(403);
    const customer = await signedInAccount(app, { accountType: 'customer' });
    expect(
      (
        await request(app)
          .post(ADJUST)
          .set('Origin', ORIGIN)
          .set('Idempotency-Key', randomUUID())
          .send({})
      ).status,
    ).toBe(401);
    expect((await customer.get('/api/v1/admin/inventory')).status).toBe(403);
    expect(await stock()).toBe(5);
  });
});
