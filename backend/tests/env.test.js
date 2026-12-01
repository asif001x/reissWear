import { describe, expect, it } from 'vitest';
import { getDatabaseName, parseEnv } from '../src/config/env.js';

const base = {
  NODE_ENV: 'development',
  MONGODB_URI: 'mongodb://localhost:27017/shop_dev',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};
const issuesFor = (result, key) =>
  result.success ? [] : result.error.issues.filter((i) => i.path[0] === key);

describe('environment validation', () => {
  it('applies defaults for optional settings', () => {
    const result = parseEnv(base);
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      PORT: 5000,
      LOG_LEVEL: 'debug',
      CORS_ORIGINS: ['http://localhost:5173'],
      TRUST_PROXY: 0,
      RATE_LIMIT_WINDOW_MS: 900000,
      RATE_LIMIT_MAX: 300,
    });
  });

  it('requires MONGODB_URI and a mongodb scheme', () => {
    expect(issuesFor(parseEnv({ NODE_ENV: 'development' }), 'MONGODB_URI')).toHaveLength(1);
    expect(issuesFor(parseEnv({ ...base, MONGODB_URI: 'http://x/db' }), 'MONGODB_URI')).not.toEqual(
      [],
    );
  });

  it('requires a database name in the URI', () => {
    const result = parseEnv({ ...base, MONGODB_URI: 'mongodb://localhost:27017/?replicaSet=rs0' });
    expect(issuesFor(result, 'MONGODB_URI')[0].message).toMatch(/database name/);
  });

  it('refuses a non-test database when NODE_ENV=test', () => {
    const result = parseEnv({
      ...base,
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://h/mern_ecommerce',
    });
    expect(issuesFor(result, 'MONGODB_URI')[0].message).toMatch(/must contain "test"/);
    expect(
      parseEnv({ ...base, NODE_ENV: 'test', MONGODB_URI: 'mongodb://h/shop_test' }).success,
    ).toBe(true);
  });

  it('treats empty strings as unset', () => {
    const result = parseEnv({ ...base, PORT: '', LOG_LEVEL: '' });
    expect(result.success).toBe(true);
    expect(result.data.PORT).toBe(5000);
  });

  it('rejects invalid numbers and out-of-range values', () => {
    expect(issuesFor(parseEnv({ ...base, PORT: 'abc' }), 'PORT')).toHaveLength(1);
    expect(issuesFor(parseEnv({ ...base, TRUST_PROXY: 'true' }), 'TRUST_PROXY')).toHaveLength(1);
    expect(issuesFor(parseEnv({ ...base, TRUST_PROXY: '11' }), 'TRUST_PROXY')).toHaveLength(1);
  });

  it('parses a CORS allowlist and rejects wildcards, paths and trailing slashes', () => {
    const ok = parseEnv({
      ...base,
      CORS_ORIGINS: 'http://localhost:5173, https://shop.example.com',
    });
    expect(ok.data.CORS_ORIGINS).toEqual(['http://localhost:5173', 'https://shop.example.com']);
    for (const bad of ['*', 'https://shop.example.com/', 'https://x.com/app', 'shop.example.com']) {
      expect(issuesFor(parseEnv({ ...base, CORS_ORIGINS: bad }), 'CORS_ORIGINS')).not.toEqual([]);
    }
  });

  it('requires https origins in production', () => {
    const result = parseEnv({ ...base, NODE_ENV: 'production', CORS_ORIGINS: 'http://shop.com' });
    expect(issuesFor(result, 'CORS_ORIGINS')[0].message).toMatch(/https/);
  });

  it('extracts database names from standard and SRV URIs', () => {
    expect(getDatabaseName('mongodb://a:1,b:2/shop?replicaSet=rs0')).toBe('shop');
    expect(getDatabaseName('mongodb+srv://u:p@cluster.example.net/shop_prod')).toBe('shop_prod');
    expect(getDatabaseName('mongodb://localhost:27017')).toBe('');
  });
});

describe('auth and email settings', () => {
  const production = {
    ...base,
    NODE_ENV: 'production',
    CORS_ORIGINS: 'https://shop.example.com',
    CLIENT_URL: 'https://shop.example.com',
    COOKIE_SECURE: 'true',
    AWS_REGION: 'ap-south-1',
    AWS_S3_BUCKET: 'shop-images',
    AWS_S3_PUBLIC_BASE_URL: 'https://d1234abcd.cloudfront.net',
  };

  it('requires a JWT secret of at least 32 characters', () => {
    expect(
      issuesFor(parseEnv({ ...base, JWT_ACCESS_SECRET: undefined }), 'JWT_ACCESS_SECRET'),
    ).toHaveLength(1);
    expect(
      issuesFor(parseEnv({ ...base, JWT_ACCESS_SECRET: 'short' }), 'JWT_ACCESS_SECRET'),
    ).toHaveLength(1);
  });

  it('parses token lifetimes and cookie flags', () => {
    const { data } = parseEnv({ ...base, JWT_ACCESS_TTL: '10m', COOKIE_SECURE: 'false' });
    expect(data).toMatchObject({
      ACCESS_TOKEN_TTL_SECONDS: 600,
      COOKIE_SECURE: false,
      REFRESH_TOKEN_TTL_DAYS: 7,
    });
    expect(
      issuesFor(parseEnv({ ...base, JWT_ACCESS_TTL: '15 minutes' }), 'JWT_ACCESS_TTL'),
    ).toHaveLength(1);
  });

  it('allows the placeholder secret in development but flags it, and refuses it in production', () => {
    const placeholder = 'replace-with-at-least-32-random-bytes';
    expect(
      parseEnv({ ...base, JWT_ACCESS_SECRET: placeholder }).data.JWT_SECRET_IS_PLACEHOLDER,
    ).toBe(true);
    expect(parseEnv(production).success).toBe(true);
    expect(
      issuesFor(parseEnv({ ...production, JWT_ACCESS_SECRET: placeholder }), 'JWT_ACCESS_SECRET'),
    ).toHaveLength(1);
  });

  it('requires secure cookies and an https client URL in production', () => {
    expect(
      issuesFor(parseEnv({ ...production, COOKIE_SECURE: 'false' }), 'COOKIE_SECURE'),
    ).toHaveLength(1);
    expect(
      issuesFor(parseEnv({ ...production, CLIENT_URL: 'http://shop.example.com' }), 'CLIENT_URL'),
    ).toHaveLength(1);
  });

  it('requires a sender address with RESEND_API_KEY and validates the email settings', () => {
    const key = 're_test_1234567890abcdef';
    expect(issuesFor(parseEnv({ ...base, RESEND_API_KEY: key }), 'EMAIL_FROM')).toHaveLength(1);
    expect(
      parseEnv({ ...base, RESEND_API_KEY: key, EMAIL_FROM: 'Shop <no-reply@shop.example>' })
        .success,
    ).toBe(true);
    expect(
      parseEnv({ ...base, RESEND_API_KEY: key, EMAIL_FROM: 'no-reply@shop.example' }).success,
    ).toBe(true);
    expect(
      issuesFor(parseEnv({ ...base, RESEND_API_KEY: 'not-a-key' }), 'RESEND_API_KEY'),
    ).toHaveLength(1);
    expect(issuesFor(parseEnv({ ...base, EMAIL_FROM: 'Shop <nope>' }), 'EMAIL_FROM')).toHaveLength(
      1,
    );
    expect(issuesFor(parseEnv({ ...base, EMAIL_REPLY_TO: 'nope' }), 'EMAIL_REPLY_TO')).toHaveLength(
      1,
    );
    expect(issuesFor(parseEnv({ ...base, EMAIL_PROVIDER: 'smtp' }), 'EMAIL_PROVIDER')).toHaveLength(
      1,
    );
    // Without a key, email is simply disabled (endpoints that need it answer 503).
    expect(parseEnv({ ...base }).success).toBe(true);
  });
});
