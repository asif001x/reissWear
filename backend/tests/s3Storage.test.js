import { existsSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  PRESIGNED_URL_TTL_SECONDS,
  S3_PREFIXES,
  createS3Storage,
} from '../src/integrations/storage/s3.provider.js';
import { createFakeS3 } from './helpers/fakeS3.js';

// The S3 provider against an in-memory fake of the AWS SDK client (no request leaves the
// process): what is sent, public URLs, presigned URLs for private objects, key validation,
// deletion and failures. Presigned URLs are signed by a real S3Client with dummy credentials
// (signing is local).

const BUCKET = 'shop-images';
const BASE = 'https://d1234abcd.cloudfront.net';
const webp = Buffer.from('RIFF....WEBPVP8 fake');
const signer = new S3Client({
  region: 'ap-south-1',
  credentials: {
    accessKeyId: 'AKIATESTONLYNOTREAL0',
    secretAccessKey: 'test-only-not-a-real-secret',
  },
});

let s3;
let publicStore;
let privateStore;
beforeEach(() => {
  s3 = createFakeS3();
  publicStore = createS3Storage({
    client: s3.client,
    bucket: BUCKET,
    prefix: S3_PREFIXES.PUBLIC,
    publicBaseUrl: BASE,
  });
  privateStore = createS3Storage({
    client: s3.client,
    bucket: BUCKET,
    prefix: S3_PREFIXES.PRIVATE_PAYMENTS,
    publicBaseUrl: null,
    presign: (command, options) => getSignedUrl(signer, command, options),
  });
});

describe('S3 storage provider', () => {
  it('uploads under public/<random key> and returns the AWS_S3_PUBLIC_BASE_URL URL', async () => {
    const { key, url } = await publicStore.save(webp, { contentType: 'image/webp' });
    expect(key).toMatch(/^[a-f0-9]{32}\.webp$/);
    expect(url).toBe(`${BASE}/public/${key}`);
    const [command] = s3.calls;
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toEqual({
      Bucket: BUCKET,
      Key: `public/${key}`,
      Body: webp,
      ContentType: 'image/webp',
      ContentLength: webp.length,
      CacheControl: 'public, max-age=31536000, immutable',
      IfNoneMatch: '*',
    });
    // Never a public ACL (the bucket enforces owner-only objects).
    expect(command.input).not.toHaveProperty('ACL');
  });

  it('every upload gets a new unique key', async () => {
    const keys = new Set();
    for (let i = 0; i < 20; i += 1) {
      keys.add((await publicStore.save(webp, { contentType: 'image/webp' })).key);
    }
    expect(keys.size).toBe(20);
  });

  it('private payment screenshots: no public URL, private prefix, never cached', async () => {
    const { key, url } = await privateStore.save(webp, { contentType: 'image/webp' });
    expect(url).toBeNull();
    expect(privateStore.urlFor(key)).toBeNull();
    expect(s3.keys()).toEqual([`private/payments/${key}`]);
    expect(s3.calls[0].input.CacheControl).toBe('private, no-store');
  });

  it('presigned URLs: 60 seconds, the private object only, forced inline WebP, never cached', async () => {
    const { key } = await privateStore.save(webp, { contentType: 'image/webp' });
    const url = new URL(await privateStore.presignedReadUrl(key));
    expect(PRESIGNED_URL_TTL_SECONDS).toBe(60);
    expect(url.protocol).toBe('https:');
    expect(url.pathname).toContain(`private/payments/${key}`);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('60');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[a-f0-9]{64}$/);
    expect(url.searchParams.get('response-content-type')).toBe('image/webp');
    expect(url.searchParams.get('response-cache-control')).toBe('private, no-store');
    expect(url.searchParams.get('response-content-disposition')).toMatch(/^inline/);
    // The secret never appears in the URL.
    expect(url.href).not.toContain('test-only-not-a-real-secret');
    // Signing is local: no request was sent for it.
    expect(s3.calls).toHaveLength(1);
  });

  it('public objects are never presigned (they have their public URL)', async () => {
    const { key } = await publicStore.save(webp, { contentType: 'image/webp' });
    await expect(publicStore.presignedReadUrl(key)).rejects.toThrow(/public URL/);
  });

  it('stores the bytes, reports existence, deletes', async () => {
    const { key } = await publicStore.save(webp, { contentType: 'image/webp' });
    expect(Buffer.compare(s3.objects.get(`${BUCKET}/public/${key}`).body, webp)).toBe(0);
    expect(await publicStore.exists(key)).toBe(true);
    await publicStore.remove(key);
    expect(s3.keys()).toEqual([]);
    expect(await publicStore.exists(key)).toBe(false);
    await expect(publicStore.remove(key)).resolves.toBeUndefined(); // already gone: fine
  });

  it('the public and private prefixes cannot reach each other', async () => {
    const { key } = await privateStore.save(webp, { contentType: 'image/webp' });
    expect(await publicStore.exists(key)).toBe(false);
  });

  it('refuses keys it did not generate: no traversal, no other prefix, no arbitrary key', async () => {
    for (const key of [
      '../private/payments/' + 'a'.repeat(32) + '.webp',
      'private/payments/' + 'a'.repeat(32) + '.webp',
      'a'.repeat(32) + '.png',
      'A'.repeat(32) + '.webp',
      '',
      null,
      'x/../../etc/passwd',
    ]) {
      await expect(publicStore.exists(key), String(key)).rejects.toThrow('Invalid storage key');
      await expect(publicStore.remove(key), String(key)).rejects.toThrow('Invalid storage key');
      await expect(privateStore.presignedReadUrl(key), String(key)).rejects.toThrow(
        'Invalid storage key',
      );
    }
    expect(s3.calls).toEqual([]);
    expect(() =>
      createS3Storage({ client: s3.client, bucket: BUCKET, prefix: '', publicBaseUrl: BASE }),
    ).toThrow('Unknown S3 prefix');
  });

  it('stores WebP only', async () => {
    await expect(publicStore.save(webp, { contentType: 'image/png' })).rejects.toThrow(
      /Unsupported content type/,
    );
    expect(s3.calls).toEqual([]);
  });

  it('S3 failures surface as errors (the callers answer 503); a missing object is not one', async () => {
    s3.failNext();
    await expect(publicStore.save(webp, { contentType: 'image/webp' })).rejects.toMatchObject({
      name: 'ServiceUnavailable',
    });
    s3.failNext(
      Object.assign(new Error('denied'), {
        name: 'AccessDenied',
        $metadata: { httpStatusCode: 403 },
      }),
    );
    await expect(publicStore.exists('a'.repeat(32) + '.webp')).rejects.toMatchObject({
      name: 'AccessDenied',
    });
  });
});

describe('no local storage remains', () => {
  it('there is no local provider and the adapter never touches the file system', () => {
    const dir = new URL('../src/integrations/storage/', import.meta.url);
    expect(existsSync(new URL('local.provider.js', dir))).toBe(false);
    for (const file of ['index.js', 's3.provider.js']) {
      const source = readFileSync(new URL(file, dir), 'utf8');
      expect(source).not.toMatch(/node:fs|from 'fs'|writeFile|UPLOADS_DIR/);
    }
    const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
    expect(app).not.toMatch(/express\.static|UPLOADS/);
  });

  it('without the S3 settings every store fails (no fallback)', async () => {
    vi.resetModules();
    vi.doMock('../src/config/env.js', () => ({
      env: { STORAGE_PROVIDER: 's3', AWS_S3_BUCKET: undefined, AWS_REGION: undefined },
    }));
    const storage = await import('../src/integrations/storage/index.js');
    expect(storage.isStorageConfigured()).toBe(false);
    for (const store of [storage.getStorage(), storage.getPrivateStorage()]) {
      await expect(store.save(webp, { contentType: 'image/webp' })).rejects.toMatchObject({
        name: 'StorageNotConfiguredError',
      });
      await expect(store.presignedReadUrl('a'.repeat(32) + '.webp')).rejects.toMatchObject({
        name: 'StorageNotConfiguredError',
      });
    }
    vi.doUnmock('../src/config/env.js');
    vi.resetModules();
  });
});
