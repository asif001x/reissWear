import { Router } from 'express';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import * as staff from './staff.controller.js';
import {
  staffIdParams,
  staffInviteBody,
  staffListQuery,
  staffUpdateBody,
} from './staff.validation.js';

/**
 * Mounted on the admin router (/api/v1/admin), behind authenticate + requireStaff.
 * Every route requires `staff:manage`; the service adds the assignment guards.
 */
const router = Router();
const canManage = authorize(PERMISSIONS.STAFF_MANAGE);

router.get('/staff', canManage, validate({ query: staffListQuery }), staff.listStaff);
router.post('/staff', canManage, validate({ body: staffInviteBody }), staff.inviteStaff);
router.get('/staff/:staffId', canManage, validate({ params: staffIdParams }), staff.getStaff);
router.patch(
  '/staff/:staffId',
  canManage,
  validate({ params: staffIdParams, body: staffUpdateBody }),
  staff.updateStaff,
);
router.delete('/staff/:staffId', canManage, validate({ params: staffIdParams }), staff.removeStaff);
router.post(
  '/staff/:staffId/resend-invite',
  canManage,
  validate({ params: staffIdParams }),
  staff.resendInvite,
);

export default router;
