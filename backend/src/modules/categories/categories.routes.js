import { Router } from 'express';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import {
  categoryCreateBody,
  categoryIdParams,
  categoryListQuery,
  categoryReorderBody,
  categoryUpdateBody,
} from '@shop/shared/schemas/catalogue';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import * as categories from './categories.controller.js';

/** Mounted on the admin router (authenticate + requireStaff already ran). */
const router = Router();

router.get(
  '/categories',
  authorize(P.CATEGORY_READ),
  validate({ query: categoryListQuery }),
  categories.listCategories,
);
// Fixed paths before `/:categoryId`.
router.get('/categories/tree', authorize(P.CATEGORY_READ), categories.getCategoryTree);
router.patch(
  '/categories/reorder',
  authorize(P.CATEGORY_UPDATE),
  validate({ body: categoryReorderBody }),
  categories.reorderCategories,
);
router.post(
  '/categories',
  authorize(P.CATEGORY_CREATE),
  validate({ body: categoryCreateBody }),
  categories.createCategory,
);
router.get(
  '/categories/:categoryId',
  authorize(P.CATEGORY_READ),
  validate({ params: categoryIdParams }),
  categories.getCategory,
);
router.patch(
  '/categories/:categoryId',
  authorize(P.CATEGORY_UPDATE),
  validate({ params: categoryIdParams, body: categoryUpdateBody }),
  categories.updateCategory,
);
router.delete(
  '/categories/:categoryId',
  authorize(P.CATEGORY_DELETE),
  validate({ params: categoryIdParams }),
  categories.deleteCategory,
);

export default router;
