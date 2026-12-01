import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireStaff } from '../../middleware/requireStaff.js';
import analyticsRoutes from '../../modules/analytics/analytics.routes.js';
import auditRoutes from '../../modules/audit/audit.routes.js';
import brandsRoutes from '../../modules/brands/brands.routes.js';
import categoriesRoutes from '../../modules/categories/categories.routes.js';
import { adminCourierRoutes } from '../../modules/courier/courier.routes.js';
import inventoryRoutes from '../../modules/inventory/inventory.routes.js';
import { createMediaRouter } from '../../modules/media/media.routes.js';
import { adminNewsletterRoutes } from '../../modules/newsletter/newsletter.routes.js';
import { adminOrderRoutes } from '../../modules/orders/orders.routes.js';
import { adminPaymentRoutes } from '../../modules/payments/payments.routes.js';
import { createProductsRouter } from '../../modules/products/products.routes.js';
import rolesRoutes from '../../modules/roles/roles.routes.js';
import settingsRoutes from '../../modules/settings/settings.routes.js';
import shippingRoutes from '../../modules/shipping/shipping.routes.js';
import staffRoutes from '../../modules/staff/staff.routes.js';

/**
 * /api/v1/admin. Deny by default (SECURITY.md §3): every request, including one to an unknown
 * admin path, needs a live session (`authenticate`) of an active staff member with a valid role
 * (`requireStaff`) before any module router runs. Each route then declares
 * `authorize('<permission>')`. Staff asking for an unknown path get the usual 404.
 * @param {{ uploadLimiter?: import('express').RequestHandler }} [options] one per app (in-memory)
 */
export function createAdminRouter({ uploadLimiter } = {}) {
  const router = Router();
  router.use(authenticate, requireStaff);

  router.use(rolesRoutes);
  router.use(staffRoutes);
  router.use(auditRoutes);
  // Catalogue (Phase 3)
  router.use(categoriesRoutes);
  router.use(brandsRoutes);
  router.use(createMediaRouter({ uploadLimiter }));
  router.use(createProductsRouter({ uploadLimiter }));
  router.use(inventoryRoutes);
  // Orders & shipping (Phases 6–7)
  router.use(adminOrderRoutes);
  // Courier (Steadfast): send, bulk send, refresh, settings check
  router.use(adminCourierRoutes);
  router.use(shippingRoutes);
  // Manual payments (Phase 8)
  router.use(adminPaymentRoutes);
  // Global settings (customer registration & security)
  router.use(settingsRoutes);
  // Dashboard analytics (Phase 9, first part)
  router.use(analyticsRoutes);
  // Newsletter subscribers (read-only)
  router.use(adminNewsletterRoutes);

  return router;
}
