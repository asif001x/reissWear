import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ALL_PERMISSIONS } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { applyServerErrors } from '../../../lib/formErrors.js';

export const permissionCount = (role) =>
  role.slug === SYSTEM_ROLES.SUPER_ADMIN
    ? `All (${ALL_PERMISSIONS.length})`
    : `${role.permissions.length} of ${ALL_PERMISSIONS.length}`;

const FIELDS = ['name', 'description', 'permissions'];

/** The permissions the API said the user may not grant (ESCALATION_FORBIDDEN details). */
export const missingPermissions = (error) =>
  Array.isArray(error?.details) ? error.details.map((d) => d.message) : [];

/** Maps an API error onto the form; returns the error to show above the form, if any. */
export function applyRoleError(error, setError) {
  if (!error) return null;
  if (error.code === ERROR_CODES.DUPLICATE_RESOURCE) {
    setError('name', {
      type: 'server',
      message: error.message.includes('reserved')
        ? 'This name is reserved for a system role.'
        : 'A role with this name already exists.',
    });
    return null;
  }
  if (error.code === ERROR_CODES.VALIDATION_ERROR && applyServerErrors(error, setError, FIELDS)) {
    return null;
  }
  return error;
}
