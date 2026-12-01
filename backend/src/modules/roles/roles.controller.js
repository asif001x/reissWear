import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import * as rolesService from './roles.service.js';

// HTTP only. `req.user` is the principal from `authenticate` (role and permissions loaded from
// the database on this request), never anything the client sent.

export function listPermissions(req, res) {
  sendSuccess(res, { groups: rolesService.listPermissionCatalogue() });
}

export async function listRoles(req, res) {
  const { roles, meta } = await rolesService.listRoles(req.query);
  sendSuccess(res, roles, { meta });
}

export async function getRole(req, res) {
  sendSuccess(res, { role: await rolesService.getRole(req.params.roleId) });
}

export async function createRole(req, res) {
  const role = await rolesService.createRole(req.user, req.body, requestContext(req));
  sendSuccess(res, { role }, { status: 201, message: 'Role created' });
}

export async function updateRole(req, res) {
  const role = await rolesService.updateRole(
    req.user,
    req.params.roleId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, { role }, { message: 'Role updated' });
}

export async function deleteRole(req, res) {
  await rolesService.deleteRole(req.user, req.params.roleId, requestContext(req));
  res.status(204).end();
}
