import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/config/logger.js';

function captureLogger() {
  const lines = [];
  const destination = new Writable({
    write(chunk, encoding, callback) {
      lines.push(JSON.parse(chunk.toString()));
      callback();
    },
  });
  return { logger: createLogger({ level: 'info', destination }), lines };
}

describe('logger redaction', () => {
  it('redacts credentials, tokens and auth headers', async () => {
    const { logger, lines } = captureLogger();
    logger.info(
      {
        password: 'p1',
        user: { email: 'a@b.co', password: 'p2', refreshToken: 'r1' },
        body: { token: 't1', clientSecret: 'cs' },
        req: { headers: { authorization: 'Bearer abc', cookie: 'rt=xyz', host: 'api' } },
      },
      'event',
    );
    await new Promise((resolve) => setImmediate(resolve));

    const [line] = lines;
    const text = JSON.stringify(line);
    for (const secret of ['p1', 'p2', 'r1', 't1', 'cs', 'Bearer abc', 'rt=xyz']) {
      expect(text).not.toContain(secret);
    }
    expect(line.user.email).toBe('a@b.co');
    expect(line.req.headers.host).toBe('api');
    expect(line.req.headers.authorization).toBe('[REDACTED]');
  });
});
