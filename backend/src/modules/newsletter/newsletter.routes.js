import { Router } from 'express';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import {
  newsletterSubscribeBody,
  newsletterSubscriberListQuery,
} from '@shop/shared/schemas/newsletter';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import * as newsletter from './newsletter.controller.js';

/**
 * Public sign-up (no session), limited per IP. Mounted on /api/v1.
 * @param {{ limiter?: import('express').RequestHandler }} [options] one per app (in-memory)
 */
export function createNewsletterRouter({ limiter } = {}) {
  const router = Router();
  router.post(
    '/newsletter/subscribers',
    ...(limiter ? [limiter] : []),
    validate({ body: newsletterSubscribeBody }),
    newsletter.subscribe,
  );
  return router;
}

/**
 * Mounted on the admin router (authenticate + requireStaff already ran). Read-only. Subscriber
 * emails are customer data, so the list needs `customer:read`.
 */
export const adminNewsletterRoutes = Router();

adminNewsletterRoutes.get(
  '/newsletter/subscribers',
  authorize(P.CUSTOMER_READ),
  validate({ query: newsletterSubscriberListQuery }),
  newsletter.listSubscribers,
);
