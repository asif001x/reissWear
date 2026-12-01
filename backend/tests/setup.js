// Test environment. config/env.js never reads backend/.env when NODE_ENV=test, so tests
// cannot touch a developer database. Tests that need MongoDB start an in-memory replica set
// and pass its URI explicitly; this placeholder only satisfies validation.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI ??= 'mongodb://127.0.0.1:27017/shop_test';
process.env.CORS_ORIGINS ??= 'http://localhost:5173';
process.env.LOG_LEVEL ??= 'silent';
// Test-only values (never real secrets). Email uses a capturing test transport (tests/helpers).
process.env.JWT_ACCESS_SECRET ??= 'test-only-access-secret-0123456789abcdef';
process.env.CLIENT_URL ??= 'http://localhost:5173';
process.env.EMAIL_FROM ??= 'Shop Test <no-reply@example.test>';
// Image storage: placeholder S3 settings (never a real bucket) and an in-memory fake S3 client
// (tests/helpers/fakeS3.js), so no test reaches AWS and nothing is written to disk.
process.env.STORAGE_PROVIDER ??= 's3';
process.env.STEADFAST_API_KEY ??= 'test-only-steadfast-api-key';
process.env.STEADFAST_SECRET_KEY ??= 'test-only-steadfast-secret';
process.env.STEADFAST_WEBHOOK_TOKEN ??= 'test-only-webhook-token-0123456789abcdef';
process.env.AWS_REGION ??= 'ap-south-1';
process.env.AWS_S3_BUCKET ??= 'shop-test-bucket';
process.env.AWS_S3_PUBLIC_BASE_URL ??= 'https://cdn.test.example';
const { fakeS3 } = await import('./helpers/fakeS3.js');
const { setS3ClientForTesting } = await import('../src/integrations/storage/index.js');
// Presigned URLs are signed by a real S3Client with dummy credentials: signing is local, no
// request is ever sent with it.
const { S3Client } = await import('@aws-sdk/client-s3');
const signer = new S3Client({
  region: process.env.AWS_REGION,
  credentials: {
    accessKeyId: 'AKIATESTONLYNOTREAL0',
    secretAccessKey: 'test-only-not-a-real-secret',
  },
});
setS3ClientForTesting(fakeS3.client, signer);
// Steadfast: placeholder credentials (never real) and no network. Tests that need Steadfast
// install their own fake (tests/helpers/fakeSteadfast.js); anything else fails as "unavailable".
const { setSteadfastFetchForTesting } =
  await import('../src/integrations/courier/steadfast.client.js');
setSteadfastFetchForTesting(async () => {
  throw new Error('Steadfast is not reachable from tests');
});
