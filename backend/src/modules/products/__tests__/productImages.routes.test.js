import { beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { AuditLog } from '../../audit/auditLog.model.js';
import { Media } from '../../media/media.model.js';
import { Role } from '../../roles/role.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Product } from '../product.model.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import {
  attachTestImage,
  objectIdLike,
  storedFiles,
  testImage,
} from '../../../../tests/helpers/catalogue.js';

useTestDatabase();
const app = createTestApp();
const BASE = '/api/v1/admin/products';

let staff;
let product;
beforeEach(async () => {
  await seedSystemRoles();
  staff = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
  product = (await staff.post(BASE, { name: 'Organic Tee' })).body.data.product;
});

const imagesUrl = (id = product.id) => `${BASE}/${id}/images`;
const upload = async (alt) =>
  staff.upload(imagesUrl(), await testImage({ width: 900, height: 1200 }), {
    fields: alt === undefined ? {} : { alt },
  });

describe('POST /admin/products/:id/images', () => {
  it('stores the image, appends it to the gallery and audits it', async () => {
    const before = await storedFiles();
    const res = await upload('White tee, front');
    expect(res.status).toBe(201);
    const { image, product: updated } = res.body.data;
    expect(image).toMatchObject({ alt: 'White tee, front', width: 900, height: 1200 });
    expect(image.url).toMatch(/^https:\/\/cdn\.test\.example\/public\/[a-f0-9]{32}\.webp$/);
    expect(updated.images).toEqual([image]);
    expect(updated.image).toEqual(image); // the first image is the primary one
    expect((await storedFiles()).length).toBe(before.length + 1);
    const media = await Media.findById(image.mediaId);
    expect(media.usage.map((u) => [u.entityType, u.entityId.toString()])).toEqual([
      ['product', product.id],
    ]);
    const entry = await AuditLog.findOne({ action: 'product.image_added' });
    expect(entry.metadata).toMatchObject({
      imageId: image.id,
      position: 1,
      alt: 'White tee, front',
    });
  });

  it('refuses invalid files, unknown products and bad fields without storing anything', async () => {
    const before = await storedFiles();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
    expect((await staff.upload(imagesUrl(), svg, { filename: 'x.png' })).body.error.code).toBe(
      'INVALID_IMAGE',
    );
    const unknown = await staff.upload(imagesUrl(objectIdLike), await testImage());
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('PRODUCT_NOT_FOUND');
    expect((await upload('x'.repeat(201))).status).toBe(400);
    const extra = await staff.upload(imagesUrl(), await testImage(), { fields: { url: 'x' } });
    expect(extra.status).toBe(400);
    expect(await storedFiles()).toEqual(before);
    expect((await Product.findById(product.id)).images).toHaveLength(0);
    expect(await Media.countDocuments()).toBe(0);
  });

  it('allows at most 10 images', async () => {
    for (let i = 0; i < 10; i += 1) await attachTestImage(product.id);
    const before = await storedFiles();
    const res = await upload();
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CATALOGUE_LIMIT_REACHED');
    expect(await storedFiles()).toEqual(before);
  });

  it('two uploads racing for the last slot: one wins, the other leaves no file behind', async () => {
    for (let i = 0; i < 9; i += 1) await attachTestImage(product.id);
    const before = await storedFiles();
    const image = await testImage();
    const results = await Promise.all([
      staff.upload(imagesUrl(), image),
      staff.upload(imagesUrl(), image),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await Product.findById(product.id)).images).toHaveLength(10);
    expect((await storedFiles()).length).toBe(before.length + 1);
  });

  it('needs product:update and media:upload', async () => {
    await Role.create({
      name: 'Editor',
      slug: 'editor',
      permissions: [P.PRODUCT_READ, P.PRODUCT_UPDATE],
    });
    const editor = await signedInAccount(app, { roleSlug: 'editor' });
    expect((await editor.upload(imagesUrl(), await testImage())).status).toBe(403);
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    expect((await support.upload(imagesUrl(), await testImage())).status).toBe(403);
    expect(await Media.countDocuments()).toBe(0);
  });
});

describe('ordering, alt text and removal', () => {
  async function gallery(n) {
    const ids = [];
    for (let i = 0; i < n; i += 1) ids.push((await upload(`Image ${i + 1}`)).body.data.image.id);
    return ids;
  }

  it('reorders the whole gallery; the first image becomes primary', async () => {
    const [a, b, c] = await gallery(3);
    const res = await staff.patch(`${imagesUrl()}/order`, { imageIds: [c, a, b] });
    expect(res.status).toBe(200);
    expect(res.body.data.product.images.map((img) => img.id)).toEqual([c, a, b]);
    expect(res.body.data.product.image.id).toBe(c);
    const entry = await AuditLog.findOne({ action: 'product.images_reordered' });
    expect(entry.metadata).toMatchObject({ primaryImageId: c, primaryChanged: true });

    for (const imageIds of [
      [a, b],
      [a, b, c, objectIdLike],
      [a, a, b],
    ]) {
      expect((await staff.patch(`${imagesUrl()}/order`, { imageIds })).status).toBe(400);
    }
  });

  it('updates the alt text', async () => {
    const [a] = await gallery(1);
    const res = await staff.patch(`${imagesUrl()}/${a}`, { alt: 'Front view' });
    expect(res.body.data.product.images[0].alt).toBe('Front view');
    const entry = await AuditLog.findOne({ action: 'product.image_updated' });
    expect(entry.metadata).toMatchObject({
      before: { alt: 'Image 1' },
      after: { alt: 'Front view' },
    });
    expect((await staff.patch(`${imagesUrl()}/${objectIdLike}`, { alt: 'x' })).status).toBe(404);
  });

  it('removal clears variant references and deletes the unused file', async () => {
    const [a, b] = await gallery(2);
    const variant = (
      await staff.post(`${BASE}/${product.id}/variants`, { sku: 'TEE', price: 100, imageId: a })
    ).body.data.variant;
    expect(variant.imageId).toBe(a);
    const mediaId = (await Product.findById(product.id)).images.id(a).media;
    const files = await storedFiles();

    const res = await staff.delete(`${imagesUrl()}/${a}`);
    expect(res.status).toBe(200);
    expect(res.body.data.product.images.map((img) => img.id)).toEqual([b]);
    expect(res.body.data.product.variants[0].imageId).toBeNull();
    expect(await Media.findById(mediaId)).toBeNull();
    expect((await storedFiles()).length).toBe(files.length - 1);
    const entry = await AuditLog.findOne({ action: 'product.image_removed' });
    expect(entry.metadata).toMatchObject({
      imageId: a,
      wasPrimary: true,
      clearedVariants: ['TEE'],
    });
    expect((await staff.delete(`${imagesUrl()}/${a}`)).status).toBe(404);
  });

  it('an active product keeps at least one image', async () => {
    const category = (await staff.post('/api/v1/admin/categories', { name: 'Tops' })).body.data
      .category;
    await staff.patch(`${BASE}/${product.id}`, { categoryId: category.id });
    await staff.post(`${BASE}/${product.id}/variants`, { sku: 'TEE', price: 100 });
    const [a] = await gallery(1);
    expect((await staff.patch(`${BASE}/${product.id}`, { status: 'active' })).status).toBe(200);
    const files = await storedFiles();
    const res = await staff.delete(`${imagesUrl()}/${a}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('PRODUCT_NOT_PUBLISHABLE');
    expect((await Product.findById(product.id)).images).toHaveLength(1);
    expect(await storedFiles()).toEqual(files);
  });
});
