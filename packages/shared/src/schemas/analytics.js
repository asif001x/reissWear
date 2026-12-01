import { z } from 'zod';
import { ANALYTICS_PERIODS, TOP_PRODUCTS_LIMIT } from '../constants/analytics.js';

const period = z.enum(Object.values(ANALYTICS_PERIODS)).default(ANALYTICS_PERIODS.DAILY);

/** GET /admin/analytics/sales */
export const salesAnalyticsQuery = z.strictObject({ period });

/** GET /admin/analytics/top-products */
export const topProductsQuery = z.strictObject({
  period,
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(TOP_PRODUCTS_LIMIT.MAX)
    .default(TOP_PRODUCTS_LIMIT.DEFAULT),
});
