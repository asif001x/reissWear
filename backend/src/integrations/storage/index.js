import { S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../../config/env.js';
import { S3_PREFIXES, createS3Storage } from './s3.provider.js';

/**
 * Storage adapter (docs/ARCHITECTURE.md §7, ADR-024). AWS S3 is the only provider: one bucket,
 * `public/` for catalogue and settings images (URL = AWS_S3_PUBLIC_BASE_URL + key, e.g. a
 * CloudFront distribution with OAC) and `private/payments/` for payment screenshots (never
 * public; viewed through 60-second presigned URLs handed out after an access check). There is
 * no local storage and no fallback: when S3 is not configured or fails, uploads fail with 503
 * and nothing is written anywhere else.
 */

let client = null;
let testClient = null;
let testSigner = null;
let storage = null;
let privateStorage = null;
let storageOverride = null;

/** Whether the bucket is configured (credentials may also come from an IAM role). */
export const isStorageConfigured = () =>
  Boolean(env.AWS_S3_BUCKET && env.AWS_REGION && env.AWS_S3_PUBLIC_BASE_URL);

export class StorageNotConfiguredError extends Error {
  constructor() {
    super('S3 storage is not configured (AWS_S3_BUCKET, AWS_REGION, AWS_S3_PUBLIC_BASE_URL)');
    this.name = 'StorageNotConfiguredError';
  }
}

/** The S3 client. Credentials come from the environment (AWS SDK default chain). */
function getS3Client() {
  if (testClient) return testClient;
  client ??= new S3Client({
    region: env.AWS_REGION,
    // Explicit keys when given; otherwise the SDK's default chain (e.g. an IAM role on the host).
    ...(env.AWS_ACCESS_KEY_ID && {
      credentials: {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      },
    }),
  });
  return client;
}

/** Signs a GetObject request locally (no network call). */
const presign = (command, options) => getSignedUrl(testSigner ?? getS3Client(), command, options);

/** A store that fails every call: S3 is not configured (never a silent local fallback). */
const unconfigured = () => {
  const fail = async () => {
    throw new StorageNotConfiguredError();
  };
  return {
    name: 's3',
    save: fail,
    exists: fail,
    remove: fail,
    presignedReadUrl: fail,
    urlFor: () => null,
  };
};

/** Public images (`public/`): products, categories, brands, the store logo, banners. */
export function getStorage() {
  if (storageOverride) return storageOverride;
  if (!isStorageConfigured()) return unconfigured();
  storage ??= createS3Storage({
    client: getS3Client(),
    bucket: env.AWS_S3_BUCKET,
    prefix: S3_PREFIXES.PUBLIC,
    publicBaseUrl: env.AWS_S3_PUBLIC_BASE_URL,
  });
  return storage;
}

/** Private files (`private/payments/`): payment screenshots. Objects never get a public URL. */
export function getPrivateStorage() {
  if (!isStorageConfigured()) return unconfigured();
  privateStorage ??= createS3Storage({
    client: getS3Client(),
    bucket: env.AWS_S3_BUCKET,
    prefix: S3_PREFIXES.PRIVATE_PAYMENTS,
    publicBaseUrl: null,
    presign,
  });
  return privateStorage;
}

/** Tests only: replace the public provider (e.g. one that fails) and restore it with `null`. */
export function setStorageForTests(provider) {
  storageOverride = provider;
}

/**
 * TEST DOUBLE HOOK: automated tests only. `fake` has the S3 client's shape (`send(command)`);
 * `signer` is a real S3Client with dummy credentials (signing is local, no request is sent).
 * null restores the real client. Both stores are rebuilt on the next call.
 */
export function setS3ClientForTesting(fake, signer = null) {
  testClient = fake;
  testSigner = signer;
  storage = null;
  privateStorage = null;
}
