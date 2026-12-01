import { Router } from 'express';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import {
  adminOrderListQuery,
  checkoutQuoteBody,
  customerCancelBody,
  customerOrderListQuery,
  guestOrderBody,
  guestOrderLookupBody,
  guestQuoteBody,
  orderIdParams,
  orderNoteBody,
  orderNumberParams,
  orderPaymentBody,
  orderStatusBody,
  placeOrderBody,
  staffCancelBody,
} from '@shop/shared/schemas/commerce';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { requireCustomer } from '../../middleware/requireCustomer.js';
import { validate } from '../../middleware/validate.js';
import { createCustomerPaymentRoutes } from '../payments/payments.routes.js';
import { guestOrderAccess } from './guestOrderAccess.js';
import * as orders from './orders.controller.js';

const passThrough = (req, res, next) => next();
// Without the order limit middleware (e.g. a router built on its own), no order is limited.
const noOrderClient = (req, res, next) => {
  req.orderClient = null;
  next();
};

/**
 * Customer checkout and orders (Phases 6–7): /api/v1/checkout and /api/v1/orders. Signed-in
 * customers only (staff → 403). Placing orders is rate limited per customer.
 * @param {{ orderLimiter?: import('express').RequestHandler,
 *   orderClient?: import('express').RequestHandler }} [options] one per app; `orderClient`
 *   identifies the browser and IP for the order limit (middleware/orderClient.js)
 */
export function createCustomerOrderRouters({
  orderLimiter = passThrough,
  paymentLimiter = passThrough,
  orderClient = noOrderClient,
} = {}) {
  const checkout = Router();
  checkout.use(authenticate, requireCustomer);
  checkout.post('/quote', validate({ body: checkoutQuoteBody }), orders.quote);

  const customerOrders = Router();
  customerOrders.use(authenticate, requireCustomer);
  customerOrders.post(
    '/',
    orderLimiter,
    validate({ body: placeOrderBody }),
    orderClient,
    orders.placeOrder,
  );
  customerOrders.get('/', validate({ query: customerOrderListQuery }), orders.listMyOrders);
  customerOrders.get('/:orderNumber', validate({ params: orderNumberParams }), orders.getMyOrder);
  customerOrders.post(
    '/:orderNumber/cancel',
    validate({ params: orderNumberParams, body: customerCancelBody }),
    orders.cancelMyOrder,
  );
  // Manual payment submissions (Phase 8): /orders/:orderNumber/payments...
  customerOrders.use(createCustomerPaymentRoutes({ paymentLimiter }));
  return { checkout, orders: customerOrders };
}

/**
 * Guest checkout (no account): /api/v1/checkout/guest and /api/v1/orders/guest. No session is
 * read: a signed-in staff member (or anyone) orders as a guest here. Placing an order needs
 * guest checkout to be allowed in the settings; an order is then reached only with its private
 * key (header `X-Order-Key`, checked by `guestOrderAccess`). Rate limited per IP.
 * @param {{ order?, lookup?, payment?, orderClient? }} [limiters] one per app (in-memory)
 */
export function createGuestOrderRouters({
  order = passThrough,
  lookup = passThrough,
  payment = passThrough,
  orderClient = noOrderClient,
} = {}) {
  const checkout = Router();
  checkout.post('/quote', validate({ body: guestQuoteBody }), orders.quoteGuest);

  const guestOrders = Router();
  guestOrders.post(
    '/',
    order,
    validate({ body: guestOrderBody }),
    orderClient,
    orders.placeGuestOrder,
  );
  guestOrders.post(
    '/lookup',
    lookup,
    validate({ body: guestOrderLookupBody }),
    orders.lookupGuestOrder,
  );
  guestOrders.get(
    '/:orderNumber',
    validate({ params: orderNumberParams }),
    guestOrderAccess,
    orders.getGuestOrder,
  );
  guestOrders.post(
    '/:orderNumber/cancel',
    validate({ params: orderNumberParams, body: customerCancelBody }),
    guestOrderAccess,
    orders.cancelGuestOrder,
  );
  // Manual payment submissions for the order the key opens (same handlers as customers).
  guestOrders.use(
    '/:orderNumber/payments',
    validate({ params: orderNumberParams }),
    guestOrderAccess,
  );
  guestOrders.use(createCustomerPaymentRoutes({ paymentLimiter: payment }));
  return { checkout, orders: guestOrders };
}

/** Mounted on the admin router (authenticate + requireStaff already ran). */
export const adminOrderRoutes = Router();

adminOrderRoutes.get(
  '/orders',
  authorize(P.ORDER_READ),
  validate({ query: adminOrderListQuery }),
  orders.listOrders,
);
adminOrderRoutes.get(
  '/orders/:orderId',
  authorize(P.ORDER_READ),
  validate({ params: orderIdParams }),
  orders.getOrder,
);
adminOrderRoutes.post(
  '/orders/:orderId/status',
  authorize(P.ORDER_UPDATE),
  validate({ params: orderIdParams, body: orderStatusBody }),
  orders.changeStatus,
);
adminOrderRoutes.post(
  '/orders/:orderId/cancel',
  authorize(P.ORDER_CANCEL),
  validate({ params: orderIdParams, body: staffCancelBody }),
  orders.cancelOrder,
);
adminOrderRoutes.post(
  '/orders/:orderId/payment',
  authorize(P.ORDER_UPDATE),
  validate({ params: orderIdParams, body: orderPaymentBody }),
  orders.recordPayment,
);
adminOrderRoutes.post(
  '/orders/:orderId/notes',
  authorize(P.ORDER_NOTE),
  validate({ params: orderIdParams, body: orderNoteBody }),
  orders.addNote,
);
