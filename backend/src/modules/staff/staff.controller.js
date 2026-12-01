import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import * as staffService from './staff.service.js';

// HTTP only. `req.user` is the principal from `authenticate` (role and permissions loaded from
// the database on this request), never anything the client sent.

export async function listStaff(req, res) {
  const { staff, meta } = await staffService.listStaff(req.query);
  sendSuccess(res, staff, { meta });
}

export async function getStaff(req, res) {
  sendSuccess(res, { staff: await staffService.getStaff(req.params.staffId) });
}

export async function inviteStaff(req, res) {
  const staff = await staffService.inviteStaff(req.user, req.body, requestContext(req));
  sendSuccess(res, { staff }, { status: 201, message: 'Invitation sent' });
}

export async function resendInvite(req, res) {
  const staff = await staffService.resendInvite(req.user, req.params.staffId, requestContext(req));
  sendSuccess(res, { staff }, { message: 'Invitation sent again' });
}

export async function updateStaff(req, res) {
  const staff = await staffService.updateStaff(
    req.user,
    req.params.staffId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, { staff }, { message: 'Staff member updated' });
}

export async function removeStaff(req, res) {
  await staffService.removeStaff(req.user, req.params.staffId, requestContext(req));
  res.status(204).end();
}
