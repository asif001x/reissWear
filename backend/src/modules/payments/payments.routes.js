import { Router } from 'express';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { orderNumberParams } from '@shop/shared/schemas/commerce';
import {
  adminPaymentListQuery,
  paymentApproveBody,
  paymentIdParams,
  paymentMethodCreateBody,
  paymentMethodIdParams,
  paymentMethodOrderBody,
  paymentMethodUpdateBody,
  paymentRejectBody,
  paymentSubmissionBody,
  paymentSubmissionParams,
} from '@shop/shared/schemas/payments';
import { authorize } from '../../middleware/authorize.js';
import { imageUpload } from '../../middleware/upload.js';
import { validate } from '../../middleware/validate.js';
import * as payments from './payments.controller.js';

const passThrough = (req, res, next) => next();

/**
 * Customer payment routes, mounted on the customer /orders router (authenticate +
 * requireCustomer already ran). Submitting is rate limited per customer and accepts one
 * optional screenshot (multipart field `file`, re-encoded like every upload).
 * @param {{ paymentLimiter?: import('express').RequestHandler }} [options]
 */
export function createCustomerPaymentRoutes({ paymentLimiter = passThrough } = {}) {
  const router = Router();
  router.post(
    '/:orderNumber/payments',
    validate({ params: orderNumberParams }),
    paymentLimiter,
    imageUpload({ optional: true }),
    validate({ body: paymentSubmissionBody }),
    payments.submitPayment,
  );
  router.post(
    '/:orderNumber/payments/:submissionId/withdraw',
    validate({ params: paymentSubmissionParams }),
    payments.withdrawSubmission,
  );
  router.get(
    '/:orderNumber/payments/:submissionId/screenshot',
    validate({ params: paymentSubmissionParams }),
    payments.customerScreenshot,
  );
  return router;
}

/** /admin/payments and /admin/payment-methods (authenticate + requireStaff already ran). */
export const adminPaymentRoutes = Router();

adminPaymentRoutes.get(
  '/payments',
  authorize(P.PAYMENT_READ),
  validate({ query: adminPaymentListQuery }),
  payments.listPayments,
);
// Fixed path before `/:paymentId`.
adminPaymentRoutes.get('/payments/stats', authorize(P.PAYMENT_READ), payments.paymentStats);
adminPaymentRoutes.get(
  '/payments/:paymentId',
  authorize(P.PAYMENT_READ),
  validate({ params: paymentIdParams }),
  payments.getPayment,
);
adminPaymentRoutes.get(
  '/payments/:paymentId/screenshot',
  authorize(P.PAYMENT_READ),
  validate({ params: paymentIdParams }),
  payments.adminScreenshot,
);
adminPaymentRoutes.post(
  '/payments/:paymentId/review',
  authorize(P.PAYMENT_VERIFY),
  validate({ params: paymentIdParams }),
  payments.startReview,
);
adminPaymentRoutes.post(
  '/payments/:paymentId/approve',
  authorize(P.PAYMENT_VERIFY),
  validate({ params: paymentIdParams, body: paymentApproveBody }),
  payments.approvePayment,
);
adminPaymentRoutes.post(
  '/payments/:paymentId/reject',
  authorize(P.PAYMENT_REJECT),
  validate({ params: paymentIdParams, body: paymentRejectBody }),
  payments.rejectPayment,
);

adminPaymentRoutes.get('/payment-methods', authorize(P.PAYMENT_METHOD_READ), payments.listMethods);
adminPaymentRoutes.post(
  '/payment-methods',
  authorize(P.PAYMENT_METHOD_CREATE),
  validate({ body: paymentMethodCreateBody }),
  payments.createMethod,
);
// Fixed path before `/:methodId`.
adminPaymentRoutes.patch(
  '/payment-methods/order',
  authorize(P.PAYMENT_METHOD_UPDATE),
  validate({ body: paymentMethodOrderBody }),
  payments.reorderMethods,
);
adminPaymentRoutes.get(
  '/payment-methods/:methodId',
  authorize(P.PAYMENT_METHOD_READ),
  validate({ params: paymentMethodIdParams }),
  payments.getMethod,
);
adminPaymentRoutes.patch(
  '/payment-methods/:methodId',
  authorize(P.PAYMENT_METHOD_UPDATE),
  validate({ params: paymentMethodIdParams, body: paymentMethodUpdateBody }),
  payments.updateMethod,
);
adminPaymentRoutes.delete(
  '/payment-methods/:methodId',
  authorize(P.PAYMENT_METHOD_DELETE),
  validate({ params: paymentMethodIdParams }),
  payments.deleteMethod,
);
