import { Router } from 'express';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import * as analytics from './analytics.controller.js';
import { salesAnalyticsQuery, topProductsQuery } from './analytics.validation.js';

/** Mounted on the admin router (authenticate + requireStaff already ran). Read-only. */
const router = Router();

router.get(
  '/analytics/sales',
  authorize(P.ANALYTICS_READ),
  validate({ query: salesAnalyticsQuery }),
  analytics.salesAnalytics,
);
router.get(
  '/analytics/top-products',
  authorize(P.ANALYTICS_READ),
  validate({ query: topProductsQuery }),
  analytics.topProducts,
);

export default router;
