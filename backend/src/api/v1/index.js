import { Router } from 'express';
import { sendSuccess } from '../../lib/response.js';
import { createAuthRouter } from '../../modules/auth/auth.routes.js';
import cartRoutes from '../../modules/cart/cart.routes.js';
import {
  createCustomerOrderRouters,
  createGuestOrderRouters,
} from '../../modules/orders/orders.routes.js';
import { createNewsletterRouter } from '../../modules/newsletter/newsletter.routes.js';
import publicSettingsRoutes from '../../modules/settings/settings.public.routes.js';
import storefrontRoutes from '../../modules/storefront/storefront.routes.js';
import accountRoutes from '../../modules/users/users.routes.js';
import { createAdminRouter } from './admin.js';

/**
 * Mounts every v1 module router. Built per app instance so per-route rate limiters
 * (in-memory) are not shared between test apps.
 * @param {{ authLimiters: ReturnType<typeof import('../../middleware/rateLimiters.js').createAuthRateLimiters>,
 *   uploadLimiter?: import('express').RequestHandler,
 *   orderLimiter?: import('express').RequestHandler,
 *   paymentLimiter?: import('express').RequestHandler,
 *   guestLimiters?: { order, lookup, payment },
 *   newsletterLimiter?: import('express').RequestHandler,
 *   orderClient?: import('express').RequestHandler }} options
 */
export function createV1Router({
  authLimiters,
  uploadLimiter,
  orderLimiter,
  paymentLimiter,
  guestLimiters,
  newsletterLimiter,
  orderClient,
}) {
  const router = Router();
  const customerOrders = createCustomerOrderRouters({ orderLimiter, paymentLimiter, orderClient });
  const guest = createGuestOrderRouters({ ...guestLimiters, orderClient });

  router.get('/', (req, res) => sendSuccess(res, { name: 'shop-api', version: 'v1' }));
  router.use('/auth', createAuthRouter(authLimiters));
  router.use('/account', accountRoutes);
  // Cart, checkout and orders (Phases 5–7): the signed-in customer's own data.
  router.use('/cart', cartRoutes);
  // Guest checkout (no account) first: its paths would otherwise reach the customer routers.
  router.use('/checkout/guest', guest.checkout);
  router.use('/orders/guest', guest.orders);
  router.use('/checkout', customerOrders.checkout);
  router.use('/orders', customerOrders.orders);
  router.use('/admin', createAdminRouter({ uploadLimiter }));
  // Public catalogue (Phase 4): read-only, no session.
  router.use(storefrontRoutes);
  // Store identity for the storefront (name, logo, header, footer).
  router.use(publicSettingsRoutes);
  // Newsletter sign-up from the home page (public, per-IP limit).
  router.use(createNewsletterRouter({ limiter: newsletterLimiter }));

  return router;
}
