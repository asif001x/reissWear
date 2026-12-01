import { Router } from 'express';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import {
  inventoryAdjustBody,
  inventoryListQuery,
  movementListQuery,
} from '@shop/shared/schemas/catalogue';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import * as inventory from './inventory.controller.js';

/** Mounted on the admin router (authenticate + requireStaff already ran). */
const router = Router();

router.get(
  '/inventory',
  authorize(P.INVENTORY_READ),
  validate({ query: inventoryListQuery }),
  inventory.listInventory,
);
router.post(
  '/inventory/adjust',
  authorize(P.INVENTORY_UPDATE),
  validate({ body: inventoryAdjustBody }),
  inventory.adjustStock,
);
router.get(
  '/inventory/movements',
  authorize(P.INVENTORY_READ),
  validate({ query: movementListQuery }),
  inventory.listMovements,
);

export default router;
