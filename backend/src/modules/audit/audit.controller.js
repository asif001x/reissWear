import { sendSuccess } from '../../lib/response.js';
import * as auditService from './audit.service.js';

// HTTP only. Read-only by design: there is no create, update or delete endpoint.

export async function listAuditLogs(req, res) {
  const { auditLogs, meta } = await auditService.listAuditLogs(req.query);
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, auditLogs, { meta });
}

export async function getAuditLog(req, res) {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { auditLog: await auditService.getAuditLog(req.params.auditLogId) });
}
