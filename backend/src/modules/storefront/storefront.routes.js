import { Router } from 'express';
import {
  publicBrandListQuery,
  publicProductListQuery,
  slugParams,
} from '@shop/shared/schemas/storefront';
import { validate } from '../../middleware/validate.js';
import * as storefront from './storefront.controller.js';

/**
 * Public catalogue (Phase 4): GET only, no session needed, mounted at /api/v1 next to (and
 * separate from) the deny-by-default /admin router. Every query is strictly validated.
 */
const router = Router();

// Fixed paths before `/:slug`.
router.get('/categories/tree', storefront.getCategoryTree);
router.get('/categories/:slug', validate({ params: slugParams }), storefront.getCategory);
router.get('/brands', validate({ query: publicBrandListQuery }), storefront.listBrands);
router.get('/brands/:slug', validate({ params: slugParams }), storefront.getBrand);
router.get('/products', validate({ query: publicProductListQuery }), storefront.listProducts);
router.get('/products/:slug', validate({ params: slugParams }), storefront.getProduct);
router.get('/products/:slug/related', validate({ params: slugParams }), storefront.relatedProducts);

export default router;
