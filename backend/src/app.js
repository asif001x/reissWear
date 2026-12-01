import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { buildCorsOptions } from './config/cors.js';
import { env } from './config/env.js';
import { logger as defaultLogger } from './config/logger.js';
import healthRoutes from './api/health.routes.js';
import { createV1Router } from './api/v1/index.js';
import { errorHandler } from './middleware/errorHandler.js';
import { httpLogger } from './middleware/httpLogger.js';
import { notFound } from './middleware/notFound.js';
import { DEVICE_COOKIE_NAME, orderClient } from './middleware/orderClient.js';
import { createWebhookRouter } from './modules/courier/courier.routes.js';
import {
  createAuthRateLimiters,
  createGuestRateLimiters,
  createNewsletterRateLimiter,
  createOrderRateLimiter,
  createPaymentRateLimiter,
  createRateLimiter,
  createUploadRateLimiter,
  DEFAULT_AUTH_RATE_LIMITS,
  DEFAULT_GUEST_RATE_LIMITS,
  DEFAULT_NEWSLETTER_RATE_LIMIT,
  DEFAULT_ORDER_RATE_LIMIT,
  DEFAULT_PAYMENT_RATE_LIMIT,
  DEFAULT_UPLOAD_RATE_LIMIT,
} from './middleware/rateLimiters.js';
import { requireTrustedOrigin } from './middleware/requireTrustedOrigin.js';
import { requestId } from './middleware/requestId.js';

export const JSON_BODY_LIMIT = '100kb';

/**
 * Builds the Express app without starting a server (used by server.js and Supertest).
 * Options default to the validated environment; tests override them.
 */
export function createApp({
  trustProxy = env.TRUST_PROXY,
  corsOrigins = env.CORS_ORIGINS,
  rateLimit = { windowMs: env.RATE_LIMIT_WINDOW_MS, limit: env.RATE_LIMIT_MAX },
  authRateLimits = DEFAULT_AUTH_RATE_LIMITS,
  uploadRateLimit = DEFAULT_UPLOAD_RATE_LIMIT,
  orderRateLimit = DEFAULT_ORDER_RATE_LIMIT,
  paymentRateLimit = DEFAULT_PAYMENT_RATE_LIMIT,
  guestRateLimits = DEFAULT_GUEST_RATE_LIMITS,
  newsletterRateLimit = DEFAULT_NEWSLETTER_RATE_LIMIT,
  // The order limit (`order_limits` setting) needs the browser and IP of each order. Test
  // apps turn it off unless a test is about the limit (they place many orders from one IP).
  orderLimits = true,
  webhookRateLimit = { windowMs: 60 * 1000, limit: 600 },
  logger = defaultLogger,
} = {}) {
  const app = express();

  app.set('trust proxy', trustProxy);
  app.disable('x-powered-by');

  app.use(requestId);
  app.use(httpLogger(logger));
  app.use(helmet());
  app.use(cors(buildCorsOptions(corsOrigins)));

  app.use(healthRoutes);
  // Images are not served by the API: public ones come from CloudFront, payment screenshots
  // only from access-checked endpoints (ADR-024). There is no /uploads route.

  // Provider webhooks: their own limiter and token check, before the per-IP API limit (one
  // provider address sends many updates) and the browser Origin check (no cookies involved).
  app.use(
    '/api/v1/webhooks',
    createWebhookRouter({ limiter: createRateLimiter(webhookRateLimit) }),
  );
  app.use('/api', createRateLimiter(rateLimit));
  // Cookie-authenticated API: state-changing requests must come from an allowed origin (ADR-013).
  app.use(
    '/api',
    requireTrustedOrigin({
      allowedOrigins: corsOrigins,
      // The device cookie too: another site cannot place orders that count against a browser.
      cookieNames: [env.ACCESS_COOKIE_NAME, env.REFRESH_COOKIE_NAME, DEVICE_COOKIE_NAME],
    }),
  );
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use(
    '/api/v1',
    createV1Router({
      authLimiters: createAuthRateLimiters(authRateLimits),
      uploadLimiter: createUploadRateLimiter(uploadRateLimit),
      orderLimiter: createOrderRateLimiter(orderRateLimit),
      paymentLimiter: createPaymentRateLimiter(paymentRateLimit),
      guestLimiters: createGuestRateLimiters(guestRateLimits),
      newsletterLimiter: createNewsletterRateLimiter(newsletterRateLimit),
      orderClient: orderClient({ enabled: orderLimits }),
    }),
  );

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
