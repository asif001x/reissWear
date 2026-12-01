import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

const ALLOWED_ORIGIN = 'http://localhost:5173';
const app = createApp({ corsOrigins: [ALLOWED_ORIGIN] });

const expectErrorEnvelope = (res, status, code) => {
  expect(res.status).toBe(status);
  expect(res.headers['content-type']).toMatch(/application\/json/);
  expect(res.body).toMatchObject({ success: false, error: { code } });
  expect(typeof res.body.error.message).toBe('string');
  expect(res.body.requestId).toBe(res.headers['x-request-id']);
  // Never leak internals.
  expect(JSON.stringify(res.body)).not.toMatch(/at \S+ \(|node_modules|[A-Z]:\\|stack/);
};

describe('health probes', () => {
  it('GET /health returns ok without caching', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { status: 'ok' } });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('GET /ready returns 503 NOT_READY while the database is not connected', async () => {
    const res = await request(app).get('/ready');
    expectErrorEnvelope(res, 503, 'NOT_READY');
    expect(res.body.error.details).toEqual({ database: 'disconnected' });
  });
});

describe('API v1 routing', () => {
  it('serves the v1 index', async () => {
    const res = await request(app).get('/api/v1');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { name: 'shop-api', version: 'v1' } });
  });

  it('returns a JSON 404 for unknown routes', async () => {
    expectErrorEnvelope(await request(app).get('/api/v1/nope'), 404, 'ROUTE_NOT_FOUND');
    expectErrorEnvelope(await request(app).get('/api/v2'), 404, 'ROUTE_NOT_FOUND');
  });
});

describe('request body handling', () => {
  it('rejects malformed JSON with 400 INVALID_JSON', async () => {
    const res = await request(app)
      .post('/api/v1')
      .set('Content-Type', 'application/json')
      .send('{"a":');
    expectErrorEnvelope(res, 400, 'INVALID_JSON');
  });

  it('rejects bodies over 100kb with 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await request(app)
      .post('/api/v1')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ x: 'a'.repeat(110 * 1024) }));
    expectErrorEnvelope(res, 413, 'PAYLOAD_TOO_LARGE');
  });

  it('rejects non-UTF charsets with 415', async () => {
    const res = await request(app)
      .post('/api/v1')
      .set('Content-Type', 'application/json; charset=latin1')
      .send('{}');
    expectErrorEnvelope(res, 415, 'UNSUPPORTED_MEDIA_TYPE');
  });
});

describe('security headers', () => {
  it('sets helmet headers and hides x-powered-by', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['strict-transport-security']).toMatch(/max-age=\d+/);
    expect(res.headers['content-security-policy']).toMatch(/default-src 'self'/);
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });
});

describe('request id', () => {
  it('generates an id when none is supplied', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('echoes a safe caller id and replaces an unsafe one', async () => {
    const ok = await request(app).get('/health').set('X-Request-Id', 'abc-123');
    expect(ok.headers['x-request-id']).toBe('abc-123');
    const bad = await request(app).get('/health').set('X-Request-Id', 'x'.repeat(65));
    expect(bad.headers['x-request-id']).not.toBe('x'.repeat(65));
  });
});

describe('CORS', () => {
  it('answers preflight for an allowed origin with credentials', async () => {
    const res = await request(app)
      .options('/api/v1')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,authorization');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['access-control-allow-headers']).toMatch(/Authorization/);
  });

  it('never allows other origins (no wildcard)', async () => {
    const res = await request(app)
      .options('/api/v1')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    const simple = await request(app).get('/api/v1').set('Origin', 'https://evil.example');
    expect(simple.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('rate limiting', () => {
  const limited = (trustProxy) =>
    createApp({
      trustProxy,
      corsOrigins: [ALLOWED_ORIGIN],
      rateLimit: { windowMs: 60_000, limit: 2 },
    });

  it('returns 429 RATE_LIMITED with standard headers after the limit', async () => {
    const appUnderTest = limited(0);
    await request(appUnderTest).get('/api/v1').expect(200);
    const second = await request(appUnderTest).get('/api/v1').expect(200);
    expect(second.headers['ratelimit-remaining']).toBe('0');
    const res = await request(appUnderTest).get('/api/v1');
    expectErrorEnvelope(res, 429, 'RATE_LIMITED');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('does not rate limit health probes', async () => {
    const appUnderTest = limited(0);
    for (let i = 0; i < 4; i += 1) await request(appUnderTest).get('/health').expect(200);
  });

  it('behind one trusted proxy, keys on the client IP from X-Forwarded-For', async () => {
    const appUnderTest = limited(1);
    const from = (ip) => request(appUnderTest).get('/api/v1').set('X-Forwarded-For', ip);
    await from('203.0.113.1').expect(200);
    await from('203.0.113.1').expect(200);
    await from('203.0.113.1').expect(429);
    await from('203.0.113.2').expect(200); // a different client has its own bucket
  });

  it('without a trusted proxy, a spoofed X-Forwarded-For cannot bypass the limit', async () => {
    const appUnderTest = limited(0);
    const spoof = (ip) => request(appUnderTest).get('/api/v1').set('X-Forwarded-For', ip);
    await spoof('198.51.100.1').expect(200);
    await spoof('198.51.100.2').expect(200);
    await spoof('198.51.100.3').expect(429);
  });
});
