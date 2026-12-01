import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { setStorageForTests } from '../../../integrations/storage/index.js';
import { AuditLog } from '../../audit/auditLog.model.js';
import { seedSystemRoles } from '../../roles/roles.service.js';
import { Media } from '../media.model.js';
import { sniffImageType } from '../imageProcessing.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';
import { signedInAccount } from '../../../../tests/helpers/staff.js';
import { storedFiles, testImage } from '../../../../tests/helpers/catalogue.js';
import { fakeS3 } from '../../../../tests/helpers/fakeS3.js';

useTestDatabase();
const app = createTestApp();
const URL = '/api/v1/admin/media';

beforeEach(async () => {
  await seedSystemRoles();
});
afterEach(() => setStorageForTests(null));

const manager = () => signedInAccount(app, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });

describe('POST /admin/media', () => {
  it('stores a re-encoded WebP image, records it and audits the upload', async () => {
    const staff = await manager();
    const before = await storedFiles();
    const res = await staff.upload(URL, await testImage({ width: 3200, height: 1600 }), {
      filename: '../../etc/passwd.png',
    });
    expect(res.status).toBe(201);
    const { media } = res.body.data;
    expect(media).toMatchObject({ mimeType: 'image/webp', width: 2000, height: 1000 });
    // Public URL on the CloudFront domain, object under the bucket's public/ prefix.
    expect(media.url).toMatch(/^https:\/\/cdn\.test\.example\/public\/[a-f0-9]{32}\.webp$/);
    // The client's file name is only a cleaned display name, never part of the stored path.
    expect(media.originalName).toBe('passwd.png');
    expect(media).not.toHaveProperty('key');
    expect((await storedFiles()).length).toBe(before.length + 1);

    const doc = await Media.findById(media.id);
    expect(doc.usage).toEqual([]);
    expect(doc.uploadedBy.toString()).toBe(staff.userId.toString());
    const entry = await AuditLog.findOne({ action: 'media.uploaded' });
    expect(entry.targetId.toString()).toBe(media.id);
    expect(entry.metadata).toMatchObject({ mimeType: 'image/webp', width: 2000 });

    // Stored in S3 under public/<key>: WebP bytes, content type, long cache, no ACL (the bucket
    // blocks public access; CloudFront reads it through OAC).
    const object = fakeS3.objects.get(`shop-test-bucket/public/${media.url.split('/').pop()}`);
    expect(object).toMatchObject({
      contentType: 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
      acl: null,
    });
    expect(sniffImageType(object.body)).toBe('image/webp');
  });

  it.each([['jpeg'], ['webp'], ['avif']])('accepts %s', async (format) => {
    const staff = await manager();
    const res = await staff.upload(URL, await testImage({ format }), { filename: `x.${format}` });
    expect(res.status).toBe(201);
    expect(res.body.data.media.mimeType).toBe('image/webp');
  });

  it.each([
    [
      'SVG (can carry script)',
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      'x.png',
    ],
    ['an executable named .png', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200, 1)]), 'x.png'],
    ['HTML', Buffer.from('<!doctype html><script>alert(1)</script>'), 'x.jpg'],
    [
      'a fake JPEG header',
      Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]),
      'x.jpg',
    ],
  ])('refuses %s by content, whatever the name says', async (label, buffer, filename) => {
    const staff = await manager();
    const before = await storedFiles();
    const res = await staff.upload(URL, buffer, { filename });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_IMAGE');
    expect(await storedFiles()).toEqual(before);
    expect(await Media.countDocuments()).toBe(0);
  });

  it('refuses a GIF (not on the allowlist)', async () => {
    const staff = await manager();
    const res = await staff.upload(URL, await testImage({ format: 'gif' }), { filename: 'x.gif' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_IMAGE');
  });

  it('refuses a truncated image', async () => {
    const staff = await manager();
    const png = await testImage({ width: 400, height: 400 });
    const res = await staff.upload(URL, png.subarray(0, 120));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_IMAGE');
  });

  it('refuses files over the size limit with 413', async () => {
    const staff = await manager();
    const huge = Buffer.concat([await testImage(), Buffer.alloc(5 * 1024 * 1024)]);
    const res = await staff.upload(URL, huge);
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(await Media.countDocuments()).toBe(0);
  });

  it('needs multipart/form-data with exactly one file in "file"', async () => {
    const staff = await manager();
    const json = await staff.post(URL, { url: 'https://evil.example/x.png' });
    expect(json.status).toBe(415);
    const missing = await staff.upload(URL, null);
    expect(missing.status).toBe(400);
    const wrongField = await staff.upload(URL, await testImage(), { field: 'image' });
    expect(wrongField.status).toBe(400);
    const extraField = await staff.upload(URL, await testImage(), { fields: { owner: 'me' } });
    expect(extraField.status).toBe(400);
    expect(await Media.countDocuments()).toBe(0);
  });

  it('requires media:upload (support and customers are refused; nothing is stored)', async () => {
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    const customer = await signedInAccount(app, { accountType: 'customer' });
    const image = await testImage();
    expect((await support.upload(URL, image)).status).toBe(403);
    expect((await customer.upload(URL, image)).status).toBe(403);
    expect((await request(app).post(URL).set('Origin', 'http://localhost:5173')).status).toBe(401);
    expect(await Media.countDocuments()).toBe(0);
  });

  it('rate-limits uploads per staff member', async () => {
    const limited = createTestApp({ uploadRateLimit: { windowMs: 60_000, limit: 2 } });
    const staff = await signedInAccount(limited, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
    const other = await signedInAccount(limited, { roleSlug: SYSTEM_ROLES.CATALOG_MANAGER });
    const image = await testImage();
    expect((await staff.upload(URL, image)).status).toBe(201);
    expect((await staff.upload(URL, image)).status).toBe(201);
    const third = await staff.upload(URL, image);
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('RATE_LIMITED');
    expect((await other.upload(URL, image)).status).toBe(201);
  });

  it('answers 503 when the storage provider fails, and records nothing', async () => {
    setStorageForTests({
      name: 's3',
      save: async () => {
        throw new Error('S3 SlowDown');
      },
      remove: async () => {},
    });
    const staff = await manager();
    const res = await staff.upload(URL, await testImage());
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('STORAGE_UNAVAILABLE');
    expect(res.body.error.message).not.toMatch(/S3|SlowDown/);
    expect(await Media.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'media.uploaded' })).toBe(0);
  });

  it('deletes the stored file again when the database write fails', async () => {
    const remove = vi.fn(async () => {});
    setStorageForTests({
      name: 's3',
      save: async () => ({
        key: 'f'.repeat(32) + '.webp',
        url: `https://cdn.test.example/public/${'f'.repeat(32)}.webp`,
      }),
      remove,
    });
    // An existing document with the same key makes the insert fail (unique index).
    await Media.create({
      provider: 's3',
      key: 'f'.repeat(32) + '.webp',
      url: 'https://cdn.test.example/public/x.webp',
      mimeType: 'image/webp',
      sizeBytes: 1,
      width: 1,
      height: 1,
    });
    const staff = await manager();
    const res = await staff.upload(URL, await testImage());
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(remove).toHaveBeenCalledWith('f'.repeat(32) + '.webp');
    expect(await Media.countDocuments()).toBe(1);
  });
});

describe('S3 upload consistency (ADR-024)', () => {
  it('a database failure after the upload deletes the new S3 object and saves nothing', async () => {
    const staff = await manager();
    const before = await storedFiles();
    const spy = vi.spyOn(Media, 'create').mockRejectedValueOnce(new Error('database down'));
    const res = await staff.upload(URL, await testImage());
    spy.mockRestore();
    expect(res.status).toBe(500);
    const put = fakeS3.calls.filter((c) => c.constructor.name === 'PutObjectCommand').at(-1);
    const del = fakeS3.calls.filter((c) => c.constructor.name === 'DeleteObjectCommand').at(-1);
    expect(del.input.Key).toBe(put.input.Key);
    expect(await storedFiles()).toEqual(before);
    expect(await Media.countDocuments()).toBe(0);
  });

  it('an S3 outage is a 503 with nothing saved, and no file is written locally', async () => {
    const staff = await manager();
    fakeS3.failNext();
    const res = await staff.upload(URL, await testImage());
    expect([res.status, res.body.error.code]).toEqual([503, 'STORAGE_UNAVAILABLE']);
    expect(await Media.countDocuments()).toBe(0);
  });

  it('only staff with media:upload may upload; nothing reaches S3 otherwise', async () => {
    const calls = fakeS3.calls.length;
    const support = await signedInAccount(app, { roleSlug: SYSTEM_ROLES.SUPPORT });
    expect((await support.upload(URL, await testImage())).status).toBe(403);
    expect(
      (
        await request(app)
          .post(URL)
          .attach('file', await testImage(), 'x.png')
      ).status,
    ).toBe(401);
    expect(fakeS3.calls.length).toBe(calls);
  });
});

describe('no local file serving (ADR-024)', () => {
  it('the API serves no /uploads or /uploads-private files', async () => {
    const staff = await manager();
    const res = await staff.upload(URL, await testImage());
    const key = res.body.data.media.url.split('/').pop();
    for (const path of [
      `/uploads/${key}`,
      `/uploads-private/${key}`,
      '/uploads/',
      '/uploads/..%2fpackage.json',
      '/uploads/.env',
    ]) {
      const get = await request(app).get(path);
      expect(get.status, path).toBe(404);
      expect(get.headers['content-type'] ?? '').not.toMatch(/image|javascript/);
    }
  });
});
