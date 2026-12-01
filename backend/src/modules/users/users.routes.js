import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireCustomer } from '../../middleware/requireCustomer.js';
import { validate } from '../../middleware/validate.js';
import * as account from './users.controller.js';
import {
  addressBody,
  addressIdParams,
  addressUpdateBody,
  profileUpdateBody,
} from './users.validation.js';

/** /api/v1/account: the signed-in customer's own profile and address book. */
const router = Router();

// Deny by default: every route below needs a live session of a customer (staff → 403).
router.use(authenticate, requireCustomer);

router.get('/profile', account.getProfile);
router.patch('/profile', validate({ body: profileUpdateBody }), account.updateProfile);

router.get('/addresses', account.listAddresses);
router.post('/addresses', validate({ body: addressBody }), account.addAddress);
router.patch(
  '/addresses/:addressId',
  validate({ params: addressIdParams, body: addressUpdateBody }),
  account.updateAddress,
);
router.delete(
  '/addresses/:addressId',
  validate({ params: addressIdParams }),
  account.deleteAddress,
);
router.post(
  '/addresses/:addressId/default',
  validate({ params: addressIdParams }),
  account.setDefaultAddress,
);

export default router;
