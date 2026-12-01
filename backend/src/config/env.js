import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const ENV_FILE = fileURLToPath(new URL('../../.env', import.meta.url));

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];
const PLACEHOLDER_SECRET = 'replace-with-at-least-32-random-bytes';
const ttlSeconds = (ttl) => Number(ttl.slice(0, -1)) * { s: 1, m: 60, h: 3600 }[ttl.at(-1)];
const DEFAULT_LOG_LEVEL = { development: 'debug', test: 'silent', production: 'info' };

// Database name from a mongodb:// or mongodb+srv:// URI ('' when the URI has no path).
export const getDatabaseName = (uri) =>
  /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]*)/.exec(uri)?.[1] ?? '';

const isExactOrigin = (value) => {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
  } catch {
    return false;
  }
};

const origin = z
  .string()
  .refine(
    isExactOrigin,
    'must be an exact origin such as https://shop.example.com (no path, trailing slash or wildcard)',
  );

const commaList = (item) =>
  z
    .string()
    .transform((s) =>
      s
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean),
    )
    .pipe(z.array(item).min(1));

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
    MONGODB_URI: z
      .string()
      .regex(/^mongodb(\+srv)?:\/\//, 'must be a mongodb:// or mongodb+srv:// URI'),
    CORS_ORIGINS: commaList(origin).default(['http://localhost:5173']),
    // Number of reverse proxies in front of the API. Never "true" (lets clients spoof their IP).
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
    RATE_LIMIT_WINDOW_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .default(15 * 60 * 1000),
    RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),

    // --- Auth (Phase 1). Both tokens travel in httpOnly cookies (ADR-013). ---
    JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters (use random bytes)'),
    JWT_ACCESS_SECRET_PREVIOUS: z.string().min(32).optional(),
    JWT_ACCESS_TTL: z
      .string()
      .regex(/^\d+[smh]$/, 'must look like 900s, 15m or 1h')
      .default('15m'),
    JWT_ISSUER: z.string().min(1).default('mern-ecommerce-api'),
    JWT_AUDIENCE: z.string().min(1).default('mern-ecommerce-web'),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    REFRESH_TOKEN_REMEMBER_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    ACCESS_COOKIE_NAME: z
      .string()
      .regex(/^[A-Za-z0-9_-]+$/)
      .default('at'),
    REFRESH_COOKIE_NAME: z
      .string()
      .regex(/^[A-Za-z0-9_-]+$/)
      .default('rt'),
    COOKIE_SECURE: z.stringbool().default(false),
    // The storefront origin used to build links in emails.
    CLIENT_URL: origin.default('http://localhost:5173'),

    // --- Email (Resend, ADR-023). No RESEND_API_KEY = email disabled: requests that need email
    // fail clearly with 503 EMAIL_NOT_CONFIGURED (nothing is faked). The key stays on the
    // server: it is never sent to the SPA, returned by an API or logged. ---
    EMAIL_PROVIDER: z.enum(['resend']).default('resend'),
    RESEND_API_KEY: z
      .string()
      .trim()
      .regex(/^re_[A-Za-z0-9_-]{8,}$/, 'must be a Resend API key (starts with "re_")')
      .optional(),
    // "Display Name <address>" on a domain verified in Resend. The display name is the brand
    // in emails when the store name setting is empty.
    EMAIL_FROM: z
      .string()
      .trim()
      .regex(
        /^(?:[^<>@\r\n]+<[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/,
        'must be an address or "Display Name <address>"',
      )
      .optional(),
    // Optional: where replies go (e.g. the support inbox). Plain address.
    EMAIL_REPLY_TO: z.email().optional(),

    // --- File storage (ADR-024): AWS S3 only, one bucket. `public/` images are served from
    // AWS_S3_PUBLIC_BASE_URL (CloudFront with Origin Access Control); `private/payments/`
    // screenshots are never public (60-second presigned URLs after an access check).
    // Without the bucket settings, uploads fail with 503 STORAGE_UNAVAILABLE (no local fallback).
    // Credentials are server-only: AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY, or leave both empty
    // to use the host's IAM role (the SDK's default chain). ---
    STORAGE_PROVIDER: z
      .enum(['s3'], {
        error: 'must be "s3": the local provider was removed (ADR-024); set STORAGE_PROVIDER=s3',
      })
      .default('s3'),
    UPLOAD_MAX_FILE_SIZE_MB: z.coerce.number().int().min(1).max(20).default(5),
    AWS_REGION: z
      .string()
      .trim()
      .regex(/^[a-z]{2}(-[a-z]+)+-\d$/, 'must be an AWS region such as ap-south-1')
      .optional(),
    AWS_ACCESS_KEY_ID: z
      .string()
      .trim()
      .regex(/^[A-Z0-9]{16,128}$/, 'must be an AWS access key id')
      .optional(),
    AWS_SECRET_ACCESS_KEY: z.string().trim().min(16).optional(),
    AWS_S3_BUCKET: z
      .string()
      .trim()
      .regex(
        /^(?!xn--)(?!.*\.\.)[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/,
        'must be an S3 bucket name (lowercase letters, digits, dots and hyphens)',
      )
      .optional(),
    // Where public images are served from: the CloudFront distribution in front of the bucket
    // (OAC), e.g. https://d1234abcd.cloudfront.net or https://cdn.shop.com. https, no trailing
    // slash, no query. Image URLs are <AWS_S3_PUBLIC_BASE_URL>/public/<key>.
    AWS_S3_PUBLIC_BASE_URL: z
      .string()
      .trim()
      .regex(
        /^https:\/\/[a-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~-]+)*$/i,
        'must be an https URL without a trailing slash, e.g. https://d1234abcd.cloudfront.net',
      )
      .optional(),

    // --- Steadfast courier (docs/COURIER_STEADFAST.md). Server-only: never sent to the SPA,
    // returned by an API, stored in MongoDB or logged. Without the key and secret the
    // integration reports "not configured" and nothing is sent. ---
    STEADFAST_BASE_URL: z
      .string()
      .trim()
      .regex(
        /^https:\/\/[a-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~-]+)*$/i,
        'must be an https URL without a trailing slash',
      )
      .default('https://portal.packzy.com/api/v1'),
    STEADFAST_API_KEY: z.string().trim().min(8, 'must be the Steadfast API key').optional(),
    STEADFAST_SECRET_KEY: z.string().trim().min(8, 'must be the Steadfast secret key').optional(),
    // Bearer token Steadfast sends to POST /api/v1/webhooks/steadfast (set the same value in the
    // Steadfast panel). Random, at least 32 characters: `openssl rand -hex 32`.
    STEADFAST_WEBHOOK_TOKEN: z
      .string()
      .trim()
      .regex(
        /^[A-Za-z0-9._~-]{32,200}$/,
        'must be at least 32 random letters/digits (openssl rand -hex 32)',
      )
      .optional(),
    STEADFAST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
    // Optional customer tracking link, e.g. https://example/t/{trackingCode}. Steadfast's API
    // documentation does not define one: set it only to a link format Steadfast confirmed.
    STEADFAST_TRACKING_URL_TEMPLATE: z
      .string()
      .trim()
      .regex(
        /^https:\/\/[^\s{}]+\{trackingCode\}[^\s{}]*$/,
        'must be an https URL containing {trackingCode}',
      )
      .optional(),

    // --- Initial super admin. Read only by `npm run seed` (scripts/seedDatabase.js validates
    // them with the shared email/password/name schemas); the API server never uses them. ---
    SEED_SUPER_ADMIN_EMAIL: z.string().optional(),
    SEED_SUPER_ADMIN_PASSWORD: z.string().optional(),
    SEED_SUPER_ADMIN_NAME: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (Boolean(env.STEADFAST_API_KEY) !== Boolean(env.STEADFAST_SECRET_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: [env.STEADFAST_API_KEY ? 'STEADFAST_SECRET_KEY' : 'STEADFAST_API_KEY'],
        message: 'STEADFAST_API_KEY and STEADFAST_SECRET_KEY go together',
      });
    }
    // S3: the bucket settings come together, and so do explicit credentials.
    const s3 = ['AWS_S3_BUCKET', 'AWS_REGION', 'AWS_S3_PUBLIC_BASE_URL'];
    if (s3.some((k) => env[k]) || env.NODE_ENV === 'production') {
      for (const key of s3.filter((k) => !env[k])) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message:
            env.NODE_ENV === 'production'
              ? 'is required in production (images are stored in S3)'
              : 'is required with the other S3 settings (AWS_S3_BUCKET, AWS_REGION, AWS_S3_PUBLIC_BASE_URL)',
        });
      }
    }
    if (Boolean(env.AWS_ACCESS_KEY_ID) !== Boolean(env.AWS_SECRET_ACCESS_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: [env.AWS_ACCESS_KEY_ID ? 'AWS_SECRET_ACCESS_KEY' : 'AWS_ACCESS_KEY_ID'],
        message:
          'AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY are set together (or both left empty for an IAM role)',
      });
    }
    if (env.RESEND_API_KEY && !env.EMAIL_FROM) {
      ctx.addIssue({
        code: 'custom',
        path: ['EMAIL_FROM'],
        message:
          'is required when RESEND_API_KEY is set, e.g. "Shop <no-reply@shop.example.com>" on a domain verified in Resend',
      });
    }
    const dbName = getDatabaseName(env.MONGODB_URI);
    if (!dbName) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'must include a database name, e.g. mongodb://host:27017/mern_ecommerce',
      });
    } else if (env.NODE_ENV === 'test' && !/test/i.test(dbName)) {
      // Guards against tests wiping a development or production database.
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: `database name must contain "test" when NODE_ENV=test (got "${dbName}")`,
      });
    }
    if (env.NODE_ENV === 'production') {
      if (env.JWT_ACCESS_SECRET === PLACEHOLDER_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_ACCESS_SECRET'],
          message: 'is still the .env.example placeholder; generate a random secret',
        });
      }
      if (!env.COOKIE_SECURE) {
        ctx.addIssue({
          code: 'custom',
          path: ['COOKIE_SECURE'],
          message: 'must be true in production (cookies over HTTPS only)',
        });
      }
      if (!env.CLIENT_URL.startsWith('https://')) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLIENT_URL'],
          message: 'must use https in production',
        });
      }
      for (const o of env.CORS_ORIGINS) {
        if (!o.startsWith('https://')) {
          ctx.addIssue({
            code: 'custom',
            path: ['CORS_ORIGINS'],
            message: `must use https in production (got ${o})`,
          });
        }
      }
    }
  })
  .transform((env) => ({
    ...env,
    LOG_LEVEL: env.LOG_LEVEL ?? DEFAULT_LOG_LEVEL[env.NODE_ENV],
    ACCESS_TOKEN_TTL_SECONDS: ttlSeconds(env.JWT_ACCESS_TTL),
    // Allowed outside production so an unedited local .env still boots; server.js warns.
    JWT_SECRET_IS_PLACEHOLDER: env.JWT_ACCESS_SECRET === PLACEHOLDER_SECRET,
  }));

/**
 * Validates an environment object. Empty strings count as "not set" so that
 * placeholders copied from .env.example fall back to defaults or fail clearly.
 * @param {Record<string, string | undefined>} source
 */
export function parseEnv(source) {
  const cleaned = Object.fromEntries(
    Object.entries(source).map(([k, v]) => [k, v === '' ? undefined : v]),
  );
  return envSchema.safeParse(cleaned);
}

function loadEnv() {
  // Tests get their configuration from the test harness, never from the developer's .env.
  if (process.env.NODE_ENV !== 'test' && existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

  const result = parseEnv(process.env);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    // The logger depends on validated config, so this one message goes to stderr directly.
    // eslint-disable-next-line no-console
    console.error(`Invalid environment configuration:\n${issues}\nSee backend/.env.example.`);
    process.exit(1);
  }
  return Object.freeze(result.data);
}

export const env = loadEnv();
