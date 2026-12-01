import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { Media } from '../../media/media.model.js';
import { Product } from '../../products/product.model.js';
import { Role } from '../../roles/role.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Category } from '../category.model.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { objectIdLike, storedFiles, testImage } from '../../../../tests/helpers/catalogue.js';

useTestDatabase();
const app = createTestApp();
const BASE = '/api/v1/admin/categories';

let staff;
beforeEach(async () => {
  await seedSystemRoles();
  staff = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
});

async function create(body, as = staff) {
  const res = await as.post(BASE, body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.category;
}

/** Inserted directly: products have their own tests. */
const productIn = (category, extra = {}) =>
  Product.create({
    name: 'Organic Tee',
    slug: `tee-${Math.random().toString(36).slice(2, 8)}`,
    category: category.id,
    categoryPath: [category.id, ...category.ancestors.map((a) => a.id)],
    ...extra,
  });

describe('authorization', () => {
  it('401 without a session, 403 for customers and for staff without category permissions', async () => {
    expect((await request(app).get(BASE)).status).toBe(401);
    const customer = await signedInAccount(app, { accountType: 'customer' });
    expect((await customer.get(BASE)).status).toBe(403);
    const orders = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.ORDER_MANAGER });
    expect((await orders.get(BASE)).status).toBe(403);
    expect((await orders.post(BASE, { name: 'Shoes' })).status).toBe(403);
    expect(await Category.countDocuments()).toBe(0);
  });

  it('read-only staff can list but not create, edit, reorder or delete', async () => {
    const category = await create({ name: 'Shoes' });
    await Role.create({ name: 'Viewer', slug: 'viewer', permissions: [P.CATEGORY_READ] });
    const viewer = await signedInAccount(app, { roleSlug: 'viewer' });
    expect((await viewer.get(BASE)).status).toBe(200);
    expect((await viewer.get(`${BASE}/tree`)).status).toBe(200);
    expect((await viewer.get(`${BASE}/${category.id}`)).status).toBe(200);
    expect((await viewer.post(BASE, { name: 'Bags' })).status).toBe(403);
    expect((await viewer.patch(`${BASE}/${category.id}`, { name: 'X' })).status).toBe(403);
    expect(
      (await viewer.patch(`${BASE}/reorder`, { parentId: null, categoryIds: [category.id] }))
        .status,
    ).toBe(403);
    expect((await viewer.delete(`${BASE}/${category.id}`)).status).toBe(403);
    expect((await Category.findById(category.id)).name).toBe('Shoes');
  });
});

describe('POST /admin/categories', () => {
  it('creates a top-level category with a derived slug, defaults and an audit entry', async () => {
    const category = await create({
      name: 'Café & Crème',
      description: 'Coffee things',
      seo: { title: 'Coffee', description: 'All coffee' },
    });
    expect(category).toMatchObject({
      name: 'Café & Crème',
      slug: 'cafe-creme',
      parent: null,
      ancestors: [],
      level: 0,
      status: 'active',
      sortOrder: 0,
      image: null,
      seo: { title: 'Coffee', description: 'All coffee' },
      productCount: 0,
      childCount: 0,
      createdBy: staff.userId.toString(),
    });
    const entry = await AuditLog.findOne({ action: 'category.created' });
    expect(entry.targetType).toBe('category');
    expect(entry.targetId.toString()).toBe(category.id);
    expect(entry.metadata).toMatchObject({ name: 'Café & Crème', slug: 'cafe-creme' });
    // Siblings are appended in order.
    expect((await create({ name: 'Tea' })).sortOrder).toBe(1);
  });

  it('validates input strictly', async () => {
    for (const body of [
      {},
      { name: 'A' },
      { name: 'Shoes', slug: 'Not A Slug' },
      { name: 'Shoes', status: 'deleted' },
      { name: 'Shoes', parentId: 'not-an-id' },
      { name: 'Shoes', level: 2 },
      { name: 'Shoes', ancestors: [] },
      { name: 'Shoes', seo: { title: 'x'.repeat(71) } },
      { name: '!!!' },
    ]) {
      const res = await staff.post(BASE, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await Category.countDocuments()).toBe(0);
  });

  it('slugs are unique (409 on the slug field)', async () => {
    await create({ name: 'Shoes' });
    const res = await staff.post(BASE, { name: 'Shoes' });
    expect(res.status).toBe(409);
    expect(res.body.error.details).toEqual([
      { path: 'body.slug', message: 'This slug is already used by another category' },
    ]);
    expect((await staff.post(BASE, { name: 'Shoes', slug: 'shoes-2' })).status).toBe(201);
  });

  it('builds the hierarchy (ancestors root → parent) up to three levels', async () => {
    const root = await create({ name: 'Clothing' });
    const child = await create({ name: 'Tops', parentId: root.id });
    const grandchild = await create({ name: 'T-Shirts', parentId: child.id });
    expect(child).toMatchObject({ level: 1, parent: { id: root.id, name: 'Clothing' } });
    expect(grandchild.level).toBe(2);
    expect(grandchild.ancestors.map((a) => a.slug)).toEqual(['clothing', 'tops']);

    const tooDeep = await staff.post(BASE, { name: 'Crew necks', parentId: grandchild.id });
    expect(tooDeep.status).toBe(422);
    expect(tooDeep.body.error.code).toBe('INVALID_CATEGORY_PARENT');

    const missing = await staff.post(BASE, { name: 'Orphan', parentId: objectIdLike });
    expect(missing.status).toBe(422);
    expect(missing.body.error.details[0].path).toBe('body.parentId');
  });

  it('attaches an uploaded image and tracks its use', async () => {
    const upload = await staff.upload('/api/v1/admin/media', await testImage());
    const mediaId = upload.body.data.media.id;
    const category = await create({ name: 'Bags', imageId: mediaId });
    expect(category.image).toMatchObject({ mediaId, url: upload.body.data.media.url });
    const media = await Media.findById(mediaId);
    expect(media.usage.map((u) => [u.entityType, u.entityId.toString()])).toEqual([
      ['category', category.id],
    ]);
    const missing = await staff.post(BASE, { name: 'Shoes', imageId: objectIdLike });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('MEDIA_NOT_FOUND');
    expect(await Category.countDocuments()).toBe(1);
  });
});

describe('GET /admin/categories (list, tree, detail)', () => {
  it('paginates, searches, filters by status and parent, and counts products and children', async () => {
    const clothing = await create({ name: 'Clothing' });
    const tops = await create({ name: 'Tops', parentId: clothing.id });
    await create({ name: 'Shoes', status: 'inactive' });
    await productIn(tops);
    await productIn(tops, { deletedAt: new Date() }); // deleted products are not counted

    const page = await staff.get(`${BASE}?limit=2`);
    expect(page.status).toBe(200);
    expect(page.body.meta).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: true,
    });
    // Top level first, then by position.
    expect(page.body.data.map((c) => c.name)).toEqual(['Clothing', 'Shoes']);
    expect(page.body.data[0]).toMatchObject({ productCount: 1, childCount: 1 });

    const names = async (query) =>
      (await staff.get(`${BASE}?${query}`)).body.data.map((c) => c.name);
    expect(await names('q=TOP')).toEqual(['Tops']);
    expect(await names('q=.*')).toEqual([]); // regex characters are literal
    expect(await names('status=inactive')).toEqual(['Shoes']);
    expect(await names('parentId=root')).toEqual(['Clothing', 'Shoes']);
    expect(await names(`parentId=${clothing.id}`)).toEqual(['Tops']);
    expect((await staff.get(`${BASE}?sort=name`)).status).toBe(400);
    expect((await staff.get(`${BASE}?limit=101`)).status).toBe(400);
    expect((await staff.get(`${BASE}?status[$ne]=x`)).status).toBe(400);
  });

  it('returns the whole tree nested, siblings in order', async () => {
    const b = await create({ name: 'Beta' });
    const a = await create({ name: 'Alpha', sortOrder: 0 });
    await Category.updateOne({ _id: b.id }, { sortOrder: 5 });
    const a1 = await create({ name: 'Alpha 1', parentId: a.id });
    await create({ name: 'Alpha 1x', parentId: a1.id });
    const res = await staff.get(`${BASE}/tree`);
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(4);
    const shape = (nodes) => nodes.map((n) => [n.name, shape(n.children)]);
    expect(shape(res.body.data.tree)).toEqual([
      ['Alpha', [['Alpha 1', [['Alpha 1x', []]]]]],
      ['Beta', []],
    ]);
  });

  it('detail: 404 for an unknown id, 400 for a malformed one', async () => {
    expect((await staff.get(`${BASE}/${objectIdLike}`)).body.error.code).toBe('CATEGORY_NOT_FOUND');
    expect((await staff.get(`${BASE}/nope`)).status).toBe(400);
  });
});

describe('PATCH /admin/categories/:id', () => {
  it('renaming updates the ancestors of every descendant', async () => {
    const root = await create({ name: 'Clothing' });
    const child = await create({ name: 'Tops', parentId: root.id });
    const grandchild = await create({ name: 'Tees', parentId: child.id });
    const res = await staff.patch(`${BASE}/${root.id}`, { name: 'Apparel', slug: 'apparel' });
    expect(res.status).toBe(200);
    const leaf = await Category.findById(grandchild.id);
    expect(leaf.ancestors.map((a) => [a.name, a.slug])).toEqual([
      ['Apparel', 'apparel'],
      ['Tops', 'tops'],
    ]);
    const entry = await AuditLog.findOne({ action: 'category.updated' });
    expect(entry.metadata).toMatchObject({
      changed: ['name', 'slug'],
      before: { name: 'Clothing', slug: 'clothing' },
      after: { name: 'Apparel', slug: 'apparel' },
      descendantsUpdated: 2,
    });
  });

  it('moving a subtree rewrites ancestors, levels and product category paths', async () => {
    const clothing = await create({ name: 'Clothing' });
    const sale = await create({ name: 'Sale' });
    const tops = await create({ name: 'Tops', parentId: clothing.id });
    const tees = await create({ name: 'Tees', parentId: tops.id });
    const product = await productIn(tees);

    const res = await staff.patch(`${BASE}/${tops.id}`, { parentId: sale.id });
    expect(res.status).toBe(200);
    expect(res.body.data.category).toMatchObject({ level: 1, parent: { id: sale.id } });
    const leaf = await Category.findById(tees.id);
    expect(leaf.ancestors.map((a) => a.name)).toEqual(['Sale', 'Tops']);
    const moved = await Product.findById(product.id);
    expect(moved.categoryPath.map(String).sort()).toEqual([tees.id, tops.id, sale.id].sort());

    // Back to the top level.
    expect(
      (await staff.patch(`${BASE}/${tops.id}`, { parentId: null })).body.data.category.level,
    ).toBe(0);
    expect((await Category.findById(tees.id)).level).toBe(1);
  });

  it('prevents cycles: not its own parent, not below its own descendants', async () => {
    const root = await create({ name: 'Clothing' });
    const child = await create({ name: 'Tops', parentId: root.id });
    const grandchild = await create({ name: 'Tees', parentId: child.id });
    for (const parentId of [root.id, child.id, grandchild.id]) {
      const res = await staff.patch(`${BASE}/${root.id}`, { parentId });
      expect(res.status, parentId).toBe(422);
      expect(res.body.error.code).toBe('INVALID_CATEGORY_PARENT');
    }
    expect((await Category.findById(root.id)).parent).toBeNull();
    expect(await AuditLog.countDocuments({ action: 'category.updated' })).toBe(0);
  });

  it('refuses a move that would make the tree deeper than three levels', async () => {
    const a = await create({ name: 'Alpha' });
    const a1 = await create({ name: 'Alpha 1', parentId: a.id });
    const b = await create({ name: 'Beta' });
    const b1 = await create({ name: 'Beta 1', parentId: b.id });
    // B (with its child B1) under A1 would put B1 at level 3.
    const res = await staff.patch(`${BASE}/${b.id}`, { parentId: a1.id });
    expect(res.status).toBe(422);
    // A leaf can go there.
    expect((await staff.patch(`${BASE}/${b1.id}`, { parentId: a1.id })).status).toBe(200);
  });

  it('a status change is its own audit event; an unchanged value records nothing', async () => {
    const category = await create({ name: 'Shoes' });
    const res = await staff.patch(`${BASE}/${category.id}`, { status: 'inactive' });
    expect(res.body.data.category.status).toBe('inactive');
    const entry = await AuditLog.findOne({ action: 'category.status_changed' });
    expect(entry.metadata).toMatchObject({
      before: { status: 'active' },
      after: { status: 'inactive' },
    });
    expect(await AuditLog.countDocuments({ action: 'category.updated' })).toBe(0);

    const before = await AuditLog.countDocuments();
    expect((await staff.patch(`${BASE}/${category.id}`, { status: 'inactive' })).status).toBe(200);
    expect(await AuditLog.countDocuments()).toBe(before);
    expect((await staff.patch(`${BASE}/${category.id}`, {})).status).toBe(400);
  });

  it('replacing or removing the image deletes the unused image and its file', async () => {
    const first = (await staff.upload('/api/v1/admin/media', await testImage())).body.data.media;
    const second = (await staff.upload('/api/v1/admin/media', await testImage())).body.data.media;
    const category = await create({ name: 'Bags', imageId: first.id });
    const files = await storedFiles();

    await staff.patch(`${BASE}/${category.id}`, { imageId: second.id });
    expect(await Media.findById(first.id)).toBeNull();
    expect((await storedFiles()).length).toBe(files.length - 1);

    const res = await staff.patch(`${BASE}/${category.id}`, { imageId: null });
    expect(res.body.data.category.image).toBeNull();
    expect(await Media.findById(second.id)).toBeNull();
  });

  it('an image used elsewhere is kept when one user lets go of it', async () => {
    const shared = (await staff.upload('/api/v1/admin/media', await testImage())).body.data.media;
    const a = await create({ name: 'Alpha', imageId: shared.id });
    await create({ name: 'Beta', imageId: shared.id });
    await staff.patch(`${BASE}/${a.id}`, { imageId: null });
    expect((await Media.findById(shared.id)).usage).toHaveLength(1);
  });

  it('slug conflicts on update are field errors', async () => {
    await create({ name: 'Shoes' });
    const bags = await create({ name: 'Bags' });
    const res = await staff.patch(`${BASE}/${bags.id}`, { slug: 'shoes' });
    expect(res.status).toBe(409);
    expect(res.body.error.details[0].path).toBe('body.slug');
  });
});

describe('DELETE /admin/categories/:id', () => {
  it('refuses categories with subcategories or products; deleted products do not count', async () => {
    const root = await create({ name: 'Clothing' });
    const child = await create({ name: 'Tops', parentId: root.id });
    const withChildren = await staff.delete(`${BASE}/${root.id}`);
    expect(withChildren.status).toBe(409);
    expect(withChildren.body.error).toMatchObject({
      code: 'CATEGORY_HAS_CHILDREN',
      details: { childCount: 1 },
    });

    const product = await productIn(child);
    const inUse = await staff.delete(`${BASE}/${child.id}`);
    expect(inUse.status).toBe(409);
    expect(inUse.body.error).toMatchObject({
      code: 'CATEGORY_IN_USE',
      details: { productCount: 1 },
    });

    await Product.updateOne({ _id: product.id }, { deletedAt: new Date() });
    expect((await staff.delete(`${BASE}/${child.id}`)).status).toBe(204);
    expect((await staff.delete(`${BASE}/${root.id}`)).status).toBe(204);
    expect(await Category.countDocuments()).toBe(0);
    const entry = await AuditLog.findOne({ action: 'category.deleted', targetId: root.id });
    expect(entry.metadata).toMatchObject({ name: 'Clothing', slug: 'clothing' });
  });

  it('removes the image it used; unknown ids are 404', async () => {
    const media = (await staff.upload('/api/v1/admin/media', await testImage())).body.data.media;
    const category = await create({ name: 'Bags', imageId: media.id });
    expect((await staff.delete(`${BASE}/${category.id}`)).status).toBe(204);
    expect(await Media.findById(media.id)).toBeNull();
    expect((await staff.delete(`${BASE}/${category.id}`)).status).toBe(404);
  });
});

describe('PATCH /admin/categories/reorder', () => {
  it('sets the order of all siblings and audits it', async () => {
    const root = await create({ name: 'Clothing' });
    const a = await create({ name: 'Alpha', parentId: root.id });
    const b = await create({ name: 'Beta', parentId: root.id });
    const c = await create({ name: 'Gamma', parentId: root.id });
    const res = await staff.patch(`${BASE}/reorder`, {
      parentId: root.id,
      categoryIds: [c.id, a.id, b.id],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.categories.map((x) => [x.name, x.sortOrder])).toEqual([
      ['Gamma', 0],
      ['Alpha', 1],
      ['Beta', 2],
    ]);
    const entry = await AuditLog.findOne({ action: 'category.reordered' });
    expect(entry.metadata.after).toEqual([c.id, a.id, b.id]);
  });

  it('refuses a list that is not exactly the current siblings', async () => {
    const a = await create({ name: 'Alpha' });
    const b = await create({ name: 'Beta' });
    const child = await create({ name: 'Alpha 1', parentId: a.id });
    for (const categoryIds of [[a.id], [a.id, b.id, child.id], [a.id, objectIdLike]]) {
      const res = await staff.patch(`${BASE}/reorder`, { parentId: null, categoryIds });
      expect(res.status, JSON.stringify(categoryIds)).toBe(400);
    }
    const dup = await staff.patch(`${BASE}/reorder`, { parentId: null, categoryIds: [a.id, a.id] });
    expect(dup.status).toBe(400);
    expect(await AuditLog.countDocuments({ action: 'category.reordered' })).toBe(0);
  });
});
