import { Router } from 'express';
import {
  cartItemBody,
  cartItemParams,
  cartLinesBody,
  cartQuantityBody,
} from '@shop/shared/schemas/commerce';
import { authenticate } from '../../middleware/authenticate.js';
import { requireCustomer } from '../../middleware/requireCustomer.js';
import { validate } from '../../middleware/validate.js';
import * as cart from './cart.controller.js';

/** /api/v1/cart (Phase 5). */
const router = Router();

// Public: prices a guest bag (stored only in the browser). Nothing is written.
router.post('/price', validate({ body: cartLinesBody }), cart.priceGuestCart);

// Everything else is the signed-in customer's own cart (staff → 403).
router.use(authenticate, requireCustomer);

router.get('/', cart.getCart);
router.delete('/', cart.clearCart);
router.post('/items', validate({ body: cartItemBody }), cart.addItem);
router.patch(
  '/items/:itemId',
  validate({ params: cartItemParams, body: cartQuantityBody }),
  cart.updateItem,
);
router.delete('/items/:itemId', validate({ params: cartItemParams }), cart.removeItem);
router.post('/revalidate', cart.revalidateCart);
router.post('/merge', validate({ body: cartLinesBody }), cart.mergeCart);

export default router;
