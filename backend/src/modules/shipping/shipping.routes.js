import { Router } from 'express';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import {
  shippingMethodCreateBody,
  shippingMethodIdParams,
  shippingMethodUpdateBody,
} from '@shop/shared/schemas/commerce';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import * as shipping from './shipping.controller.js';

/** Mounted on the admin router (authenticate + requireStaff already ran). */
const router = Router();

router.get('/shipping-methods', authorize(P.SHIPPING_READ), shipping.listMethods);
router.post(
  '/shipping-methods',
  authorize(P.SHIPPING_MANAGE),
  validate({ body: shippingMethodCreateBody }),
  shipping.createMethod,
);
router.patch(
  '/shipping-methods/:methodId',
  authorize(P.SHIPPING_MANAGE),
  validate({ params: shippingMethodIdParams, body: shippingMethodUpdateBody }),
  shipping.updateMethod,
);

export default router;
