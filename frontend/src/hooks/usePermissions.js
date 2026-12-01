import { useCallback, useMemo } from 'react';
import { useSelector } from 'react-redux';
import { ACCOUNT_TYPES, hasPermission } from '@shop/shared/constants/roles';
import { selectCurrentUser } from '../features/auth/authSlice.js';

const asList = (permission) =>
  permission === null || permission === undefined
    ? []
    : Array.isArray(permission)
      ? permission
      : [permission];

/**
 * UI-only permission checks with the same rule the API uses (`hasPermission` from
 * @shop/shared). They decide what to show; the API decides what is allowed.
 * - `can(p)`: one permission (null/undefined → true: "no permission needed")
 * - `canAll(ps)` / `canAny(ps)`: a string or a list
 */
export function usePermissions() {
  const user = useSelector(selectCurrentUser);
  const isStaff = user?.accountType === ACCOUNT_TYPES.STAFF;
  const can = useCallback(
    (permission) =>
      isStaff &&
      (permission === null || permission === undefined || hasPermission(user, permission)),
    [isStaff, user],
  );
  const canAll = useCallback(
    (permission) => asList(permission).every(can) && isStaff,
    [can, isStaff],
  );
  const canAny = useCallback(
    (permission) => {
      const list = asList(permission);
      return isStaff && (list.length === 0 || list.some(can));
    },
    [can, isStaff],
  );
  return useMemo(
    () => ({
      can,
      canAll,
      canAny,
      user,
      role: user?.role ?? null,
      roleName: user?.roleName ?? null,
    }),
    [can, canAll, canAny, user],
  );
}
