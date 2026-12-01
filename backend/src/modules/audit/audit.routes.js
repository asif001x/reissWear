import { Router } from 'express';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import * as audit from './audit.controller.js';
import { auditLogIdParams, auditLogListQuery } from './audit.validation.js';

/**
 * Mounted on the admin router (/api/v1/admin), behind authenticate + requireStaff.
 * Read-only: audit entries are written by audit.service.record() and never edited or deleted
 * through the API (any other method on these paths is a 404).
 */
const router = Router();

router.get(
  '/audit-logs',
  authorize(PERMISSIONS.AUDIT_READ),
  validate({ query: auditLogListQuery }),
  audit.listAuditLogs,
);
router.get(
  '/audit-logs/:auditLogId',
  authorize(PERMISSIONS.AUDIT_READ),
  validate({ params: auditLogIdParams }),
  audit.getAuditLog,
);

export default router;
