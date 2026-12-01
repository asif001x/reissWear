import { beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { InventoryMovement } from '../../inventory/inventoryMovement.model.js';
import { Role } from '../../roles/role.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Product } from '../product.model.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { attachTestImage, objectIdLike } from '../../../../tests/helpers/catalogue.js';

useTestDatabase();
const app = createTestApp();
const BASE = '/api/v1/admin/products';

let staff;
beforeEach(async () => {
  await seedSystemRoles();
  staff = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
});

async function product(body) {
  const res = await staff.post(BASE, body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.product;
}

async function variableProduct() {
  const p = await product({ name: 'Hoodie', type: 'variable' });
  await staff.patch(`${BASE}/${p.id}`, {
    options: [
      { name: 'Size', values: ['S', 'M'] },
      { name: 'Color', values: ['Red', 'Blue'] },
    ],
  });
  return p;
}

const add = (id, body) => staff.post(`${BASE}/${id}/variants`, body);

describe('simple products', () => {
  it('have exactly one variant without option values', async () => {
    const tee = await product({ name: 'Tee' });
    const withOptions = await add(tee.id, { sku: 'TEE', price: 1000, optionValues: { Size: 'M' } });
    expect(withOptions.status).toBe(422);
    expect(withOptions.body.error.code).toBe('VARIANT_OPTIONS_INVALID');

    const res = await add(tee.id, { sku: ' tee-white ', price: 1000 });
    expect(res.status).toBe(201);
    expect(res.body.data.variant).toMatchObject({
      sku: 'TEE-WHITE',
      optionValues: {},
      price: 1000,
      compareAtPrice: null,
      stock: 0,
      stockStatus: 'out_of_stock',
      status: 'active',
    });
    expect(res.body.data.product).toMatchObject({
      minPrice: 1000,
      maxPrice: 1000,
      variantCount: 1,
    });

    const second = await add(tee.id, { sku: 'TEE-2', price: 1000 });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('PRODUCT_STATE_CONFLICT');
  });
});

describe('variable products', () => {
  it('need one valid value per option, and each combination once', async () => {
    const hoodie = await variableProduct();
    const ok = await add(hoodie.id, {
      sku: 'H-S-RED',
      price: 8800,
      optionValues: { Size: 'S', Color: 'Red' },
    });
    expect(ok.status).toBe(201);
    expect(ok.body.data.variant.optionValues).toEqual({ Size: 'S', Color: 'Red' });

    const cases = [
      [{ Size: 'S' }, 422, 'Choose a value for Color'],
      [{ Size: 'S', Color: 'Red', Fit: 'Slim' }, 422, 'Fit is not an option of this product'],
      [{ Size: 'XL', Color: 'Red' }, 422, '"XL" is not a value of Size'],
      [{ Size: 's', Color: 'Red' }, 422, '"s" is not a value of Size'],
      [{ Size: 'S', Color: 'Red' }, 409, 'Another variant already has these option values'],
    ];
    for (const [optionValues, status, message] of cases) {
      const res = await add(hoodie.id, {
        sku: `X-${status}-${Math.random()}`.slice(0, 20),
        price: 1,
        optionValues,
      });
      expect(res.status, JSON.stringify(optionValues)).toBe(status);
      expect(res.body.error.details[0]).toEqual({ path: 'body.optionValues', message });
    }
  });

  it('need their options defined first', async () => {
    const p = await product({ name: 'Bare', type: 'variable' });
    const res = await add(p.id, { sku: 'B', price: 1, optionValues: {} });
    expect(res.status).toBe(422);
    expect(res.body.error.details[0].message).toMatch(/Add the product options/);
  });
});

describe('SKUs and prices', () => {
  it('SKUs are unique within a product and across products', async () => {
    const hoodie = await variableProduct();
    await add(hoodie.id, { sku: 'H-1', price: 1, optionValues: { Size: 'S', Color: 'Red' } });
    const same = await add(hoodie.id, {
      sku: 'h-1',
      price: 1,
      optionValues: { Size: 'M', Color: 'Red' },
    });
    expect(same.status).toBe(409);
    expect(same.body.error.details[0].path).toBe('body.sku');

    const other = await product({ name: 'Tee' });
    const across = await add(other.id, { sku: 'H-1', price: 1 });
    expect(across.status).toBe(409);
    expect(across.body.error.details).toEqual([
      { path: 'body.sku', message: 'This SKU is already used by another product' },
    ]);
    expect((await Product.findById(other.id)).variants).toHaveLength(0);
  });

  it('prices are integer minor units; compare-at must be higher; ranges use active variants', async () => {
    const hoodie = await variableProduct();
    for (const body of [
      { sku: 'A', price: 19.99, optionValues: { Size: 'S', Color: 'Red' } },
      { sku: 'A', price: -1, optionValues: { Size: 'S', Color: 'Red' } },
      { sku: 'A', price: '1000', optionValues: { Size: 'S', Color: 'Red' } },
      { sku: 'A', price: 1000, compareAtPrice: 1000, optionValues: { Size: 'S', Color: 'Red' } },
      { sku: 'A B', price: 1000, optionValues: { Size: 'S', Color: 'Red' } },
      { sku: 'A', price: 1000, stock: 5, optionValues: { Size: 'S', Color: 'Red' } },
    ]) {
      expect((await add(hoodie.id, body)).status, JSON.stringify(body)).toBe(400);
    }
    await add(hoodie.id, {
      sku: 'S-R',
      price: 8000,
      compareAtPrice: 9000,
      optionValues: { Size: 'S', Color: 'Red' },
    });
    const res = await add(hoodie.id, {
      sku: 'M-R',
      price: 9500,
      status: 'inactive',
      optionValues: { Size: 'M', Color: 'Red' },
    });
    expect(res.body.data.product).toMatchObject({ minPrice: 8000, maxPrice: 8000 });

    const variantId = res.body.data.variant.id;
    const activated = await staff.patch(`${BASE}/${hoodie.id}/variants/${variantId}`, {
      status: 'active',
    });
    expect(activated.body.data.product).toMatchObject({ minPrice: 8000, maxPrice: 9500 });
    const below = await staff.patch(`${BASE}/${hoodie.id}/variants/${variantId}`, {
      compareAtPrice: 9000,
    });
    expect(below.status).toBe(400);
    expect(below.body.error.details[0].path).toBe('body.compareAtPrice');
  });
});

describe('opening stock', () => {
  it('is recorded as an inventory movement', async () => {
    const tee = await product({ name: 'Tee' });
    const res = await add(tee.id, { sku: 'TEE', price: 1000, initialStock: 12 });
    expect(res.body.data.variant).toMatchObject({ stock: 12, stockStatus: 'in_stock' });
    expect(res.body.data.product.totalStock).toBe(12);
    const movement = await InventoryMovement.findOne({ product: tee.id });
    expect(movement).toMatchObject({ delta: 12, stockAfter: 12, reason: 'initial', sku: 'TEE' });
    expect(movement.actor.toString()).toBe(staff.userId.toString());
    const entry = await AuditLog.findOne({ action: 'product.variant_added' });
    expect(entry.metadata).toMatchObject({ sku: 'TEE', initialStock: 12 });
  });

  it('needs inventory:update as well', async () => {
    await Role.create({
      name: 'Editor',
      slug: 'editor',
      permissions: [P.PRODUCT_READ, P.PRODUCT_CREATE, P.PRODUCT_UPDATE],
    });
    const editor = await signedInAccount(app, { roleSlug: 'editor' });
    const tee = (await editor.post(BASE, { name: 'Tee' })).body.data.product;
    const refused = await editor.post(`${BASE}/${tee.id}/variants`, {
      sku: 'TEE',
      price: 1000,
      initialStock: 5,
    });
    expect(refused.status).toBe(403);
    expect((await Product.findById(tee.id)).variants).toHaveLength(0);
    const allowed = await editor.post(`${BASE}/${tee.id}/variants`, { sku: 'TEE', price: 1000 });
    expect(allowed.status).toBe(201);
    expect(await InventoryMovement.countDocuments()).toBe(0);
  });
});

describe('PATCH /admin/products/:id/variants/:variantId', () => {
  it('updates everything but stock, audits before/after, and checks image references', async () => {
    const tee = await product({ name: 'Tee' });
    const variant = (await add(tee.id, { sku: 'TEE', price: 1000, initialStock: 3 })).body.data
      .variant;
    const url = `${BASE}/${tee.id}/variants/${variant.id}`;
    expect((await staff.patch(url, { stock: 100 })).status).toBe(400);
    expect((await staff.patch(url, {})).status).toBe(400);
    const missingImage = await staff.patch(url, { imageId: objectIdLike });
    expect(missingImage.status).toBe(404);
    expect(missingImage.body.error.code).toBe('IMAGE_NOT_FOUND');

    const imageId = await attachTestImage(tee.id);
    const res = await staff.patch(url, {
      sku: 'TEE-WHITE',
      price: 1200,
      lowStockThreshold: 3,
      imageId,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.variant).toMatchObject({
      sku: 'TEE-WHITE',
      price: 1200,
      stock: 3,
      stockStatus: 'low_stock',
      imageId,
    });
    const entry = await AuditLog.findOne({ action: 'product.variant_updated' });
    expect(entry.metadata).toMatchObject({
      before: { sku: 'TEE', price: 1000, lowStockThreshold: null, imageId: null },
      after: { sku: 'TEE-WHITE', price: 1200, lowStockThreshold: 3, imageId },
    });
    expect(
      (await staff.patch(`${BASE}/${tee.id}/variants/${objectIdLike}`, { price: 1 })).status,
    ).toBe(404);
  });

  it('changing option values keeps combinations unique', async () => {
    const hoodie = await variableProduct();
    await add(hoodie.id, { sku: 'A', price: 1, optionValues: { Size: 'S', Color: 'Red' } });
    const b = (
      await add(hoodie.id, { sku: 'B', price: 1, optionValues: { Size: 'M', Color: 'Red' } })
    ).body.data.variant;
    const clash = await staff.patch(`${BASE}/${hoodie.id}/variants/${b.id}`, {
      optionValues: { Size: 'S', Color: 'Red' },
    });
    expect(clash.status).toBe(409);
    const fine = await staff.patch(`${BASE}/${hoodie.id}/variants/${b.id}`, {
      optionValues: { Size: 'M', Color: 'Blue' },
    });
    expect(fine.body.data.variant.optionValues).toEqual({ Size: 'M', Color: 'Blue' });
  });
});

describe('DELETE /admin/products/:id/variants/:variantId', () => {
  it('only removes variants without stock', async () => {
    const tee = await product({ name: 'Tee' });
    const variant = (await add(tee.id, { sku: 'TEE', price: 1000, initialStock: 2 })).body.data
      .variant;
    const url = `${BASE}/${tee.id}/variants/${variant.id}`;
    const refused = await staff.delete(url);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ code: 'VARIANT_HAS_STOCK', details: { stock: 2 } });

    await Product.updateOne(
      { _id: tee.id, 'variants._id': variant.id },
      { $set: { 'variants.$.stock': 0, totalStock: 0 } },
    );
    const res = await staff.delete(url);
    expect(res.status).toBe(200);
    expect(res.body.data.product.variants).toEqual([]);
    expect(await AuditLog.countDocuments({ action: 'product.variant_removed' })).toBe(1);
  });

  it('an active product keeps at least one active variant', async () => {
    const category = (await staff.post('/api/v1/admin/categories', { name: 'Tops' })).body.data
      .category;
    const tee = await product({ name: 'Tee', categoryId: category.id });
    const variant = (await add(tee.id, { sku: 'TEE', price: 1000 })).body.data.variant;
    await attachTestImage(tee.id);
    expect((await staff.patch(`${BASE}/${tee.id}`, { status: 'active' })).status).toBe(200);
    const res = await staff.delete(`${BASE}/${tee.id}/variants/${variant.id}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('PRODUCT_NOT_PUBLISHABLE');
    expect((await Product.findById(tee.id)).variants).toHaveLength(1);
  });
});
