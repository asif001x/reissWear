import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { Category } from '../../categories/category.model.js';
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
let clothing;
let tops;
let brand;
beforeEach(async () => {
  await seedSystemRoles();
  staff = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
  clothing = (await staff.post('/api/v1/admin/categories', { name: 'Clothing' })).body.data
    .category;
  tops = (await staff.post('/api/v1/admin/categories', { name: 'Tops', parentId: clothing.id }))
    .body.data.category;
  brand = (await staff.post('/api/v1/admin/brands', { name: 'Nordic Wool' })).body.data.brand;
});

async function create(body) {
  const res = await staff.post(BASE, body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.product;
}

/** A product that passes every publishing rule (still a draft). */
async function publishable(overrides = {}) {
  const product = await create({ name: 'Organic Tee', categoryId: tops.id, ...overrides });
  await staff.post(`${BASE}/${product.id}/variants`, { sku: `SKU-${product.slug}`, price: 3800 });
  await attachTestImage(product.id);
  return product;
}

const setStatus = (id, status) => staff.patch(`${BASE}/${id}`, { status });

describe('authorization', () => {
  it('401 anonymous; 403 customers and staff without product permissions', async () => {
    expect((await request(app).get(BASE)).status).toBe(401);
    const customer = await signedInAccount(app, { accountType: 'customer' });
    expect((await customer.get(BASE)).status).toBe(403);
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    expect((await support.get(BASE)).status).toBe(403);
    expect((await support.post(BASE, { name: 'Tee' })).status).toBe(403);
  });

  it('each action needs its own permission', async () => {
    const product = await create({ name: 'Organic Tee' });
    await Role.create({ name: 'Viewer', slug: 'viewer', permissions: [P.PRODUCT_READ] });
    await Role.create({
      name: 'Editor',
      slug: 'editor',
      permissions: [P.PRODUCT_READ, P.PRODUCT_UPDATE],
    });
    const viewer = await signedInAccount(app, { roleSlug: 'viewer' });
    const editor = await signedInAccount(app, { roleSlug: 'editor' });
    expect((await viewer.get(`${BASE}/${product.id}`)).status).toBe(200);
    expect((await viewer.patch(`${BASE}/${product.id}`, { name: 'X Tee' })).status).toBe(403);
    expect(
      (await viewer.post(`${BASE}/${product.id}/variants`, { sku: 'A', price: 1 })).status,
    ).toBe(403);
    expect((await editor.patch(`${BASE}/${product.id}`, { name: 'Better Tee' })).status).toBe(200);
    expect((await editor.post(BASE, { name: 'Another' })).status).toBe(403);
    expect((await editor.delete(`${BASE}/${product.id}`)).status).toBe(403);
  });
});

describe('POST /admin/products', () => {
  it('creates a draft with a derived slug, its category path and brand, and audits it', async () => {
    const product = await create({
      name: 'Organic Cotton Tee',
      categoryId: tops.id,
      brandId: brand.id,
      tags: ['Cotton', 'basics'],
      shortDescription: 'A tee',
    });
    expect(product).toMatchObject({
      slug: 'organic-cotton-tee',
      type: 'simple',
      status: 'draft',
      category: { id: tops.id, name: 'Tops', ancestors: [{ id: clothing.id }] },
      brand: { id: brand.id, name: 'Nordic Wool' },
      tags: ['cotton', 'basics'],
      variants: [],
      images: [],
      minPrice: null,
      totalStock: 0,
      publishing: { ready: false },
    });
    const doc = await Product.findById(product.id);
    expect(doc.categoryPath.map(String).sort()).toEqual([tops.id, clothing.id].sort());
    const entry = await AuditLog.findOne({ action: 'product.created' });
    expect(entry).toMatchObject({ targetType: 'product' });
    expect(entry.metadata).toMatchObject({ name: 'Organic Cotton Tee', categoryId: tops.id });
  });

  it('validates strictly: server-owned fields and unknown keys are refused', async () => {
    for (const body of [
      { name: 'T' },
      { name: 'Tee', status: 'active' },
      { name: 'Tee', totalStock: 5 },
      { name: 'Tee', minPrice: 1 },
      { name: 'Tee', variants: [] },
      { name: 'Tee', type: 'bundle' },
      { name: 'Tee', type: 'simple', options: [{ name: 'Size', values: ['M'] }] },
      { name: 'Tee', options: [{ name: 'Size', values: ['M'] }] },
      { name: 'Tee', tags: ['a', 'A'] },
      { name: 'Tee', categoryId: { $ne: null } },
      { name: 'Tee', description: 'x'.repeat(10_001) },
    ]) {
      const res = await staff.post(BASE, body);
      expect(res.status, JSON.stringify(body).slice(0, 80)).toBe(400);
    }
    expect(await Product.countDocuments()).toBe(0);
  });

  it('refuses unknown categories and brands (404 on the field) and duplicate slugs', async () => {
    const noCategory = await staff.post(BASE, { name: 'Tee', categoryId: objectIdLike });
    expect(noCategory.status).toBe(404);
    expect(noCategory.body.error).toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
    expect(noCategory.body.error.details[0].path).toBe('body.categoryId');
    const noBrand = await staff.post(BASE, { name: 'Tee', brandId: objectIdLike });
    expect(noBrand.body.error.code).toBe('BRAND_NOT_FOUND');

    await create({ name: 'Tee' });
    const dup = await staff.post(BASE, { name: 'Tee' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details[0].path).toBe('body.slug');
    expect(await Product.countDocuments()).toBe(1);
  });
});

describe('GET /admin/products', () => {
  it('filters by status, category subtree, brand, type, search and stock; paginates and sorts', async () => {
    const tee = await create({ name: 'Organic Tee', categoryId: tops.id, brandId: brand.id });
    await staff.post(`${BASE}/${tee.id}/variants`, { sku: 'TEE-1', price: 3800, initialStock: 50 });
    const hoodie = await create({ name: 'Hoodie', categoryId: clothing.id, type: 'variable' });
    await staff.patch(`${BASE}/${hoodie.id}`, { options: [{ name: 'Size', values: ['M', 'L'] }] });
    await staff.post(`${BASE}/${hoodie.id}/variants`, {
      sku: 'HOOD-M',
      price: 8800,
      optionValues: { Size: 'M' },
      initialStock: 2,
    });
    const scarf = await create({ name: 'Scarf' });
    await staff.post(`${BASE}/${scarf.id}/variants`, { sku: 'SCARF', price: 2000 });
    const gone = await create({ name: 'Gone' });
    await staff.delete(`${BASE}/${gone.id}`);

    const names = async (query) =>
      (await staff.get(`${BASE}?${query}`)).body.data.map((p) => p.name);
    expect(await names('sort=name')).toEqual(['Hoodie', 'Organic Tee', 'Scarf']);
    expect(await names(`categoryId=${clothing.id}&sort=name`)).toEqual(['Hoodie', 'Organic Tee']);
    expect(await names(`categoryId=${tops.id}`)).toEqual(['Organic Tee']);
    expect(await names(`brandId=${brand.id}`)).toEqual(['Organic Tee']);
    expect(await names('type=variable')).toEqual(['Hoodie']);
    expect(await names('q=organic')).toEqual(['Organic Tee']);
    expect(await names('q=hood-m')).toEqual(['Hoodie']); // exact SKU, any case
    expect(await names('stock=low')).toEqual(['Hoodie']);
    expect(await names('stock=out')).toEqual(['Scarf']);
    expect(await names('stock=in&sort=name')).toEqual(['Hoodie', 'Organic Tee']);
    expect(await names('sort=-minPrice')).toEqual(['Hoodie', 'Organic Tee', 'Scarf']);
    expect(await names('status=archived')).toEqual([]); // deleted products never appear

    const page = await staff.get(`${BASE}?limit=2&page=2&sort=name`);
    expect(page.body.meta).toEqual({
      page: 2,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: false,
    });
    expect(page.body.data[0]).toMatchObject({
      name: 'Scarf',
      variantCount: 1,
      skus: ['SCARF'],
      stock: { low: 0, out: 1 },
    });
    expect(page.body.data[0]).not.toHaveProperty('description');

    for (const query of ['sort=price', 'stock=some', 'limit=500', 'categoryId=x', 'q=']) {
      expect((await staff.get(`${BASE}?${query}`)).status, query).toBe(400);
    }
  });

  it('detail: the publishing checklist; 404 for unknown and deleted products', async () => {
    const product = await create({ name: 'Tee' });
    const res = await staff.get(`${BASE}/${product.id}`);
    expect(res.body.data.product.publishing).toEqual({
      ready: false,
      issues: [
        { path: 'categoryId', message: 'Choose a category' },
        { path: 'images', message: 'Add at least one image' },
        { path: 'variants', message: 'Add at least one active variant with a price' },
      ],
    });
    expect((await staff.get(`${BASE}/${objectIdLike}`)).body.error.code).toBe('PRODUCT_NOT_FOUND');
    await staff.delete(`${BASE}/${product.id}`);
    expect((await staff.get(`${BASE}/${product.id}`)).status).toBe(404);
  });
});

describe('status and publishing', () => {
  it('refuses to publish until the rules pass, then publishes and audits it', async () => {
    const product = await create({ name: 'Tee' });
    const refused = await setStatus(product.id, 'active');
    expect(refused.status).toBe(422);
    expect(refused.body.error.code).toBe('PRODUCT_NOT_PUBLISHABLE');
    expect(refused.body.error.details.map((d) => d.path)).toEqual([
      'categoryId',
      'images',
      'variants',
    ]);
    expect((await Product.findById(product.id)).status).toBe('draft');

    const ready = await publishable();
    const res = await setStatus(ready.id, 'active');
    expect(res.status).toBe(200);
    expect(res.body.data.product).toMatchObject({ status: 'active', publishing: { ready: true } });
    expect(res.body.data.product.publishedAt).toBeTruthy();
    const entry = await AuditLog.findOne({ action: 'product.published' });
    expect(entry.metadata).toMatchObject({
      before: { status: 'draft' },
      after: { status: 'active' },
    });
  });

  it('an inactive category or brand blocks publishing', async () => {
    const product = await publishable({ brandId: brand.id });
    await staff.patch(`/api/v1/admin/brands/${brand.id}`, { status: 'inactive' });
    const res = await setStatus(product.id, 'active');
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ path: 'brandId', message: 'The brand is inactive' }]);
    await staff.patch(`/api/v1/admin/brands/${brand.id}`, { status: 'active' });
    await Category.updateOne({ _id: tops.id }, { status: 'inactive' });
    expect((await setStatus(product.id, 'active')).body.error.details[0].path).toBe('categoryId');
  });

  it('an active product must stay publishable: breaking changes are refused', async () => {
    const product = await publishable();
    await setStatus(product.id, 'active');
    const noCategory = await staff.patch(`${BASE}/${product.id}`, { categoryId: null });
    expect(noCategory.status).toBe(422);
    const variantId = (await Product.findById(product.id)).variants[0].id;
    const inactive = await staff.patch(`${BASE}/${product.id}/variants/${variantId}`, {
      status: 'inactive',
    });
    expect(inactive.status).toBe(422);
    const free = await staff.patch(`${BASE}/${product.id}/variants/${variantId}`, { price: 0 });
    expect(free.status).toBe(422);
    const doc = await Product.findById(product.id);
    expect(doc.category.toString()).toBe(tops.id);
    expect(doc.variants[0]).toMatchObject({ status: 'active', price: 3800 });
  });

  it('unpublish, archive and restore are separate audit events', async () => {
    const product = await publishable();
    await setStatus(product.id, 'active');
    expect((await setStatus(product.id, 'draft')).body.data.product.status).toBe('draft');
    expect((await setStatus(product.id, 'archived')).body.data.product.status).toBe('archived');
    expect((await setStatus(product.id, 'draft')).body.data.product.status).toBe('draft');
    const actions = (await AuditLog.find({ targetId: product.id }).sort({ createdAt: 1, _id: 1 }))
      .map((e) => e.action)
      .filter((a) => !a.startsWith('product.variant') && a !== 'product.created');
    expect(actions).toEqual([
      'product.published',
      'product.unpublished',
      'product.archived',
      'product.restored',
    ]);
  });
});

describe('PATCH /admin/products/:id', () => {
  it('records changed fields before/after (long texts only by name); no-ops record nothing', async () => {
    const product = await create({ name: 'Tee', categoryId: tops.id });
    const res = await staff.patch(`${BASE}/${product.id}`, {
      name: 'Organic Tee',
      description: 'Long story',
      categoryId: clothing.id,
      seo: { title: 'Tee' },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.product).toMatchObject({
      name: 'Organic Tee',
      description: 'Long story',
      category: { id: clothing.id },
      seo: { title: 'Tee', description: '' },
    });
    const entry = await AuditLog.findOne({ action: 'product.updated' });
    expect(entry.metadata.changed.sort()).toEqual(
      ['categoryId', 'description', 'name', 'seo'].sort(),
    );
    expect(entry.metadata.before).toEqual({
      name: 'Tee',
      categoryId: tops.id,
      seo: { title: '', description: '' },
    });
    const count = await AuditLog.countDocuments();
    expect((await staff.patch(`${BASE}/${product.id}`, { name: 'Organic Tee' })).status).toBe(200);
    expect(await AuditLog.countDocuments()).toBe(count);
  });

  it('type changes need an empty product; option changes must keep variants valid', async () => {
    const product = await create({ name: 'Hoodie', type: 'variable' });
    await staff.patch(`${BASE}/${product.id}`, {
      options: [{ name: 'Size', values: ['S', 'M'] }],
    });
    await staff.post(`${BASE}/${product.id}/variants`, {
      sku: 'H-S',
      price: 100,
      optionValues: { Size: 'S' },
    });
    const type = await staff.patch(`${BASE}/${product.id}`, { type: 'simple' });
    expect(type.status).toBe(409);
    expect(type.body.error.code).toBe('PRODUCT_STATE_CONFLICT');

    const removeValue = await staff.patch(`${BASE}/${product.id}`, {
      options: [{ name: 'Size', values: ['M'] }],
    });
    expect(removeValue.status).toBe(409);
    expect(removeValue.body.error).toMatchObject({
      code: 'OPTIONS_IN_USE',
      details: [{ path: 'body.options', message: 'H-S: "S" is not a value of Size' }],
    });
    const addOption = await staff.patch(`${BASE}/${product.id}`, {
      options: [
        { name: 'Size', values: ['S', 'M'] },
        { name: 'Color', values: ['Red'] },
      ],
    });
    expect(addOption.status).toBe(409);
    const addValue = await staff.patch(`${BASE}/${product.id}`, {
      options: [{ name: 'Size', values: ['S', 'M', 'L'] }],
    });
    expect(addValue.status).toBe(200);
  });
});

describe('DELETE /admin/products/:id', () => {
  it('active products cannot be deleted; drafts are soft-deleted and audited', async () => {
    const product = await publishable();
    await setStatus(product.id, 'active');
    const refused = await staff.delete(`${BASE}/${product.id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('PRODUCT_STATE_CONFLICT');

    await setStatus(product.id, 'archived');
    expect((await staff.delete(`${BASE}/${product.id}`)).status).toBe(204);
    const doc = await Product.findById(product.id);
    expect(doc.deletedAt).toBeInstanceOf(Date);
    expect(doc.status).toBe('archived');
    const entry = await AuditLog.findOne({ action: 'product.deleted' });
    expect(entry.metadata).toMatchObject({ slug: 'organic-tee', before: { status: 'archived' } });
    expect((await staff.delete(`${BASE}/${product.id}`)).status).toBe(404);
    // A deleted product's category can now be deleted.
    expect((await staff.delete(`/api/v1/admin/categories/${tops.id}`)).status).toBe(204);
  });
});

describe('category deletion racing a product assignment', () => {
  it('never leaves a product pointing at a deleted category', async () => {
    for (let i = 0; i < 6; i += 1) {
      const category = (await staff.post('/api/v1/admin/categories', { name: `Race ${i}` })).body
        .data.category;
      const [deleted, created] = await Promise.all([
        staff.delete(`/api/v1/admin/categories/${category.id}`),
        staff.post(BASE, { name: `Race product ${i}`, categoryId: category.id }),
      ]);
      const exists = await Category.exists({ _id: category.id });
      if (created.status === 201) {
        expect(exists, `round ${i}`).toBeTruthy();
        expect(deleted.status).toBe(409);
      } else {
        expect(exists).toBeFalsy();
        expect(deleted.status).toBe(204);
        expect(created.status).toBe(404);
      }
    }
  });
});
