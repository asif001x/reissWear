import { Router } from 'express';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import * as roles from './roles.controller.js';
import { roleCreateBody, roleIdParams, roleListQuery, roleUpdateBody } from './roles.validation.js';

/**
 * Mounted on the admin router (/api/v1/admin), behind authenticate + requireStaff.
 * Every route declares its permission explicitly.
 */
const router = Router();

router.get('/permissions', authorize(PERMISSIONS.ROLE_READ), roles.listPermissions);

router.get(
  '/roles',
  authorize(PERMISSIONS.ROLE_READ),
  validate({ query: roleListQuery }),
  roles.listRoles,
);
router.post(
  '/roles',
  authorize(PERMISSIONS.ROLE_MANAGE),
  validate({ body: roleCreateBody }),
  roles.createRole,
);
router.get(
  '/roles/:roleId',
  authorize(PERMISSIONS.ROLE_READ),
  validate({ params: roleIdParams }),
  roles.getRole,
);
router.patch(
  '/roles/:roleId',
  authorize(PERMISSIONS.ROLE_MANAGE),
  validate({ params: roleIdParams, body: roleUpdateBody }),
  roles.updateRole,
);
router.delete(
  '/roles/:roleId',
  authorize(PERMISSIONS.ROLE_MANAGE),
  validate({ params: roleIdParams }),
  roles.deleteRole,
);

export default router;
