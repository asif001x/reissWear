import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { Media } from '../../media/media.model.js';
import { Product } from '../../products/product.model.js';
import { Role } from '../../roles/role.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Brand } from '../brand.model.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { objectIdLike, testImage } from '../../../../tests/helpers/catalogue.js';

useTestDatabase();
const app = createTestApp();
const BASE = '/api/v1/admin/brands';

let staff;
beforeEach(async () => {
  await seedSystemRoles();
  staff = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
});

async function create(body) {
  const res = await staff.post(BASE, body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.brand;
}

describe('authorization', () => {
  it('401 anonymous, 403 customers and staff without brand permissions', async () => {
    expect((await request(app).get(BASE)).status).toBe(401);
    const customer = await signedInAccount(app, { accountType: 'customer' });
    expect((await customer.post(BASE, { name: 'Acme' })).status).toBe(403);
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    expect((await support.get(BASE)).status).toBe(403);
    expect(await Brand.countDocuments()).toBe(0);
  });

  it('each action needs its own permission', async () => {
    const brand = await create({ name: 'Acme' });
    await Role.create({
      name: 'Brand editor',
      slug: 'brand_editor',
      permissions: [P.BRAND_READ, P.BRAND_UPDATE],
    });
    const editor = await signedInAccount(app, { roleSlug: 'brand_editor' });
    expect((await editor.patch(`${BASE}/${brand.id}`, { description: 'Hi' })).status).toBe(200);
    expect((await editor.post(BASE, { name: 'Other' })).status).toBe(403);
    expect((await editor.delete(`${BASE}/${brand.id}`)).status).toBe(403);
  });
});

describe('POST /admin/brands', () => {
  it('creates a brand with a derived slug and an audit entry', async () => {
    const brand = await create({
      name: 'Nordic Wool Co.',
      website: 'https://nordic.example',
      description: 'Knitwear',
      seo: { title: 'Nordic Wool' },
    });
    expect(brand).toMatchObject({
      slug: 'nordic-wool-co',
      website: 'https://nordic.example',
      status: 'active',
      logo: null,
      productCount: 0,
      seo: { title: 'Nordic Wool', description: '' },
    });
    const entry = await AuditLog.findOne({ action: 'brand.created' });
    expect(entry).toMatchObject({ targetType: 'brand' });
    expect(entry.metadata).toMatchObject({
      name: 'Nordic Wool Co.',
      website: 'https://nordic.example',
    });
  });

  it('validates fields, including the website scheme', async () => {
    for (const body of [
      { name: 'X' },
      { name: 'Acme', website: 'javascript:alert(1)' },
      { name: 'Acme', website: 'ftp://acme.example' },
      { name: 'Acme', website: 'acme.example' },
      { name: 'Acme', productCount: 3 },
      { name: 'Acme', logo: { url: 'https://evil.example/x.png' } },
    ]) {
      const res = await staff.post(BASE, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect((await create({ name: 'Acme', website: '' })).website).toBeNull();
  });

  it('names are unique ignoring case; slugs are unique', async () => {
    await create({ name: 'Acme' });
    const sameName = await staff.post(BASE, { name: 'ACME', slug: 'acme-2' });
    expect(sameName.status).toBe(409);
    expect(sameName.body.error.details[0].path).toBe('body.name');
    const sameSlug = await staff.post(BASE, { name: 'Acme Two', slug: 'acme' });
    expect(sameSlug.status).toBe(409);
    expect(sameSlug.body.error.details[0].path).toBe('body.slug');
  });

  it('uses an uploaded logo', async () => {
    const media = (await staff.upload('/api/v1/admin/media', await testImage())).body.data.media;
    const brand = await create({ name: 'Acme', logoId: media.id });
    expect(brand.logo).toMatchObject({ mediaId: media.id, url: media.url });
    const missing = await staff.post(BASE, { name: 'Other', logoId: objectIdLike });
    expect(missing.status).toBe(404);
    expect(missing.body.error.details[0].path).toBe('body.logoId');
  });
});

describe('GET /admin/brands', () => {
  it('paginates, searches, filters by status, sorts and counts products', async () => {
    const acme = await create({ name: 'Acme', sortOrder: 2 });
    await create({ name: 'Zephyr', sortOrder: 1 });
    await create({ name: 'Bolt', status: 'inactive', sortOrder: 3 });
    await Product.create({ name: 'Anvil', slug: 'anvil', brand: acme.id });

    const res = await staff.get(`${BASE}?limit=2`);
    expect(res.body.meta).toMatchObject({ total: 3, totalPages: 2, hasNextPage: true });
    expect(res.body.data.map((b) => b.name)).toEqual(['Zephyr', 'Acme']);
    expect(res.body.data[1].productCount).toBe(1);

    const names = async (query) =>
      (await staff.get(`${BASE}?${query}`)).body.data.map((b) => b.name);
    expect(await names('sort=name')).toEqual(['Acme', 'Bolt', 'Zephyr']);
    expect(await names('status=inactive')).toEqual(['Bolt']);
    expect(await names('q=ZEP')).toEqual(['Zephyr']);
    expect((await staff.get(`${BASE}?sort=-name`)).status).toBe(400);
    expect((await staff.get(`${BASE}/${objectIdLike}`)).body.error.code).toBe('BRAND_NOT_FOUND');
  });
});

describe('PATCH /admin/brands/:id', () => {
  it('audits status changes separately from other edits, with before/after', async () => {
    const brand = await create({ name: 'Acme' });
    const res = await staff.patch(`${BASE}/${brand.id}`, {
      status: 'inactive',
      description: 'Anvils',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.brand).toMatchObject({ status: 'inactive', description: 'Anvils' });
    const status = await AuditLog.findOne({ action: 'brand.status_changed' });
    expect(status.metadata).toMatchObject({
      before: { status: 'active' },
      after: { status: 'inactive' },
    });
    const updated = await AuditLog.findOne({ action: 'brand.updated' });
    expect(updated.metadata).toMatchObject({
      changed: ['description'],
      before: { description: '' },
      after: { description: 'Anvils' },
    });
  });

  it('replacing the logo deletes the old unused image', async () => {
    const first = (await staff.upload('/api/v1/admin/media', await testImage())).body.data.media;
    const second = (await staff.upload('/api/v1/admin/media', await testImage())).body.data.media;
    const brand = await create({ name: 'Acme', logoId: first.id });
    await staff.patch(`${BASE}/${brand.id}`, { logoId: second.id });
    expect(await Media.findById(first.id)).toBeNull();
    expect((await Media.findById(second.id)).usage).toHaveLength(1);
  });
});

describe('DELETE /admin/brands/:id', () => {
  it('refuses a brand used by products; allows it once they are deleted', async () => {
    const brand = await create({ name: 'Acme' });
    const product = await Product.create({ name: 'Anvil', slug: 'anvil', brand: brand.id });
    const res = await staff.delete(`${BASE}/${brand.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'BRAND_IN_USE', details: { productCount: 1 } });

    await Product.updateOne({ _id: product.id }, { deletedAt: new Date() });
    expect((await staff.delete(`${BASE}/${brand.id}`)).status).toBe(204);
    expect(await Brand.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'brand.deleted' })).toBe(1);
    expect((await staff.delete(`${BASE}/${brand.id}`)).status).toBe(404);
  });
});
