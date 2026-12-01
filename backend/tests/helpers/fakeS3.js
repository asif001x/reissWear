import { DeleteObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';

/**
 * TEST DOUBLE: an in-memory S3 client (`send(command)` like the real S3Client) for the AWS SDK
 * commands the storage provider uses. Installed for every test file by tests/setup.js, so no
 * test ever talks to AWS. Errors look like the SDK's (`name`, `$metadata.httpStatusCode`).
 */
export function createFakeS3() {
  const objects = new Map();
  const calls = [];
  const failures = [];

  const sdkError = (name, status) =>
    Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });

  const client = {
    async send(command) {
      calls.push(command);
      const failure = failures.shift();
      if (failure) throw failure;
      const { Bucket, Key } = command.input;
      const id = `${Bucket}/${Key}`;
      if (command instanceof PutObjectCommand) {
        if (command.input.IfNoneMatch === '*' && objects.has(id)) {
          throw sdkError('PreconditionFailed', 412);
        }
        objects.set(id, {
          body: Buffer.from(command.input.Body),
          contentType: command.input.ContentType,
          cacheControl: command.input.CacheControl,
          acl: command.input.ACL ?? null,
        });
        return { ETag: '"fake"' };
      }
      if (command instanceof HeadObjectCommand) {
        const object = objects.get(id);
        if (!object) throw sdkError('NotFound', 404);
        return { ContentLength: object.body.length, ContentType: object.contentType };
      }
      if (command instanceof DeleteObjectCommand) {
        objects.delete(id);
        return {};
      }
      throw new Error(`Fake S3: unsupported command ${command.constructor.name}`);
    },
  };

  return {
    client,
    objects,
    calls,
    /** The next call fails with `err` (default: a 503 like S3's "SlowDown"/outage). */
    failNext(err = sdkError('ServiceUnavailable', 503)) {
      failures.push(err);
    },
    /** Object keys under `prefix` (without the bucket). */
    keys(prefix = '') {
      return [...objects.keys()]
        .map((id) => id.slice(id.indexOf('/') + 1))
        .filter((key) => key.startsWith(prefix))
        .sort();
    },
    reset() {
      objects.clear();
      calls.length = 0;
      failures.length = 0;
    },
  };
}

/** The fake installed by tests/setup.js (one per test file / worker). */
export const fakeS3 = createFakeS3();
