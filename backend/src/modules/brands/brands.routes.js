import { Router } from 'express';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import {
  brandCreateBody,
  brandIdParams,
  brandListQuery,
  brandUpdateBody,
} from '@shop/shared/schemas/catalogue';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import * as brands from './brands.controller.js';

/** Mounted on the admin router (authenticate + requireStaff already ran). */
const router = Router();

router.get(
  '/brands',
  authorize(P.BRAND_READ),
  validate({ query: brandListQuery }),
  brands.listBrands,
);
router.post(
  '/brands',
  authorize(P.BRAND_CREATE),
  validate({ body: brandCreateBody }),
  brands.createBrand,
);
router.get(
  '/brands/:brandId',
  authorize(P.BRAND_READ),
  validate({ params: brandIdParams }),
  brands.getBrand,
);
router.patch(
  '/brands/:brandId',
  authorize(P.BRAND_UPDATE),
  validate({ params: brandIdParams, body: brandUpdateBody }),
  brands.updateBrand,
);
router.delete(
  '/brands/:brandId',
  authorize(P.BRAND_DELETE),
  validate({ params: brandIdParams }),
  brands.deleteBrand,
);

export default router;
