import express, { Router } from 'express';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { orderIdParams } from '@shop/shared/schemas/commerce';
import { courierBulkBody, steadfastWebhookBody } from '@shop/shared/schemas/courier';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import * as courier from './courier.controller.js';

/** Mounted on the admin router (authenticate + requireStaff already ran). */
export const adminCourierRoutes = Router();

adminCourierRoutes.get('/courier/steadfast', authorize(P.SETTINGS_READ), courier.status);
adminCourierRoutes.post('/courier/steadfast/verify', authorize(P.SETTINGS_UPDATE), courier.verify);
adminCourierRoutes.post(
  '/courier/steadfast/bulk',
  authorize(P.ORDER_UPDATE),
  validate({ body: courierBulkBody }),
  courier.bulk,
);
adminCourierRoutes.post(
  '/orders/:orderId/courier/send',
  authorize(P.ORDER_UPDATE),
  validate({ params: orderIdParams }),
  courier.send,
);
adminCourierRoutes.post(
  '/orders/:orderId/courier/refresh',
  authorize(P.ORDER_UPDATE),
  validate({ params: orderIdParams }),
  courier.refresh,
);
adminCourierRoutes.post(
  '/orders/:orderId/courier/reconcile',
  authorize(P.ORDER_UPDATE),
  validate({ params: orderIdParams }),
  courier.reconcile,
);
adminCourierRoutes.get(
  '/orders/:orderId/courier/fraud-check',
  authorize(P.ORDER_READ),
  validate({ params: orderIdParams }),
  courier.fraudCheck,
);

/**
 * /api/v1/webhooks: provider callbacks. Mounted before the global per-IP limiter and the
 * Origin check (Steadfast is not a browser and sends no cookies); it has its own limiter, a
 * small JSON body limit and token authentication before the body is even parsed.
 * @param {{ limiter?: import('express').RequestHandler }} [options]
 */
export function createWebhookRouter({ limiter = (req, res, next) => next() } = {}) {
  const router = Router();
  router.post(
    '/steadfast',
    limiter,
    courier.verifyWebhookToken,
    express.json({ limit: '16kb' }),
    validate({ body: steadfastWebhookBody }),
    courier.webhook,
  );
  return router;
}
