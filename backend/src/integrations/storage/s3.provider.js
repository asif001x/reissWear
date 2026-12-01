import { randomBytes } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';

// Keys are generated here and nowhere else: 32 random hex characters plus a fixed extension.
// User file names never reach S3, and every operation checks the key, so no request can name
// another object (no `../`, no other prefix, no arbitrary key).
export const STORAGE_KEY = /^[a-f0-9]{32}\.webp$/;
const EXTENSIONS = { 'image/webp': 'webp' };

// The only two places objects live in the bucket (docs/ARCHITECTURE.md §7, ADR-024).
export const S3_PREFIXES = Object.freeze({
  PUBLIC: 'public/',
  PRIVATE_PAYMENTS: 'private/payments/',
});

/** Lifetime of a presigned download URL for a private object. */
export const PRESIGNED_URL_TTL_SECONDS = 60;

const assertKey = (key) => {
  if (typeof key !== 'string' || !STORAGE_KEY.test(key)) throw new Error('Invalid storage key');
};

const isNotFound = (err) =>
  err?.name === 'NoSuchKey' || err?.name === 'NotFound' || err?.$metadata?.httpStatusCode === 404;

/**
 * One prefix of the S3 bucket. `publicBaseUrl` (AWS_S3_PUBLIC_BASE_URL, e.g. the CloudFront
 * origin `https://d123.cloudfront.net`) makes it the public store: saved objects get
 * `<publicBaseUrl>/<prefix><key>`. With `publicBaseUrl: null` the store is private (payment
 * screenshots): objects never get a public URL; an endpoint that has checked access asks for a
 * presigned URL that expires after PRESIGNED_URL_TTL_SECONDS. Objects are never given an ACL
 * (the bucket enforces owner-only objects and blocks public access).
 * @param {{ client: { send: Function }, bucket: string, prefix: string,
 *   publicBaseUrl: string | null,
 *   presign?: (command: GetObjectCommand, options: { expiresIn: number }) => Promise<string> }} options
 */
export function createS3Storage({ client, bucket, prefix, publicBaseUrl, presign }) {
  if (!Object.values(S3_PREFIXES).includes(prefix)) throw new Error('Unknown S3 prefix');
  const objectKey = (key) => {
    assertKey(key);
    return `${prefix}${key}`;
  };
  const urlFor = (key) => (publicBaseUrl === null ? null : `${publicBaseUrl}/${objectKey(key)}`);

  return {
    name: 's3',
    prefix,
    urlFor,

    /** Stores `buffer` under a new random key. @returns {Promise<{ key: string, url: string | null }>} */
    async save(buffer, { contentType }) {
      const extension = EXTENSIONS[contentType];
      if (!extension) throw new Error(`Unsupported content type for storage: ${contentType}`);
      const key = `${randomBytes(16).toString('hex')}.${extension}`;
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: objectKey(key),
          Body: buffer,
          ContentType: contentType,
          ContentLength: buffer.length,
          // Keys are random and never reused: public files can be cached for good; private
          // ones must never be cached by anything in between.
          CacheControl:
            publicBaseUrl === null ? 'private, no-store' : 'public, max-age=31536000, immutable',
          // Never overwrite an existing object (a key collision fails instead).
          IfNoneMatch: '*',
        }),
      );
      return { key, url: urlFor(key) };
    },

    /** Whether the object exists (HeadObject). */
    async exists(key) {
      try {
        await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey(key) }));
        return true;
      } catch (err) {
        if (isNotFound(err)) return false;
        throw err;
      }
    },

    /**
     * A GET URL for one private object, valid for PRESIGNED_URL_TTL_SECONDS. Only for the
     * private store, and only after the caller checked access. The response is forced to be an
     * inline, never-cached WebP image whatever the object's metadata says.
     */
    async presignedReadUrl(key) {
      if (publicBaseUrl !== null) throw new Error('Public objects have a public URL');
      if (!presign) throw new Error('Presigning is not available');
      return presign(
        new GetObjectCommand({
          Bucket: bucket,
          Key: objectKey(key),
          ResponseContentType: 'image/webp',
          ResponseCacheControl: 'private, no-store',
          ResponseContentDisposition: 'inline; filename="payment-screenshot.webp"',
        }),
        { expiresIn: PRESIGNED_URL_TTL_SECONDS },
      );
    },

    /** Deletes a stored object. An object that is already gone is not an error (S3 semantics). */
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey(key) }));
    },
  };
}
