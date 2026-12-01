import { useEffect, useId, useRef } from 'react';
import { roleMayHold } from '@shop/shared/constants/roles';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { cn } from '../../../lib/cn.js';
import { PERMISSION_GROUPS, describePermission } from '../labels.js';
import { canGrant } from '../staffRules.js';

function GroupToggle({ label, checked, indeterminate, disabled, onChange }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        aria-label={`All ${label} permissions`}
        className="size-4 accent-brand-600"
      />
      {label}
    </label>
  );
}

/**
 * Permission checkboxes grouped by resource, from the shared catalogue. A permission the
 * signed-in user does not hold cannot be added (the API refuses escalation too), but one the
 * role already had (`original`) can be removed and put back. A reserved permission
 * (`settings:update`: Super Admin and Admin only) cannot be added to any other role
 * (`roleSlug`; none for a new custom role), only removed. `readOnly` shows the selection.
 */
export default function RolePermissionSelector({
  value,
  onChange,
  original = [],
  readOnly = false,
  roleSlug = null,
  error,
}) {
  const { user } = usePermissions();
  const errorId = useId();
  const selected = new Set(value);
  const reserved = (permission) => !roleMayHold(roleSlug, permission);
  const selectable = (permission) => {
    if (readOnly) return false;
    if (reserved(permission)) return selected.has(permission); // can only be removed
    return canGrant(user, permission) || original.includes(permission);
  };

  const toggle = (permission) => {
    const next = new Set(selected);
    if (next.has(permission)) next.delete(permission);
    else next.add(permission);
    onChange(PERMISSION_GROUPS.flatMap((g) => g.permissions).filter((p) => next.has(p)));
  };

  const toggleGroup = (group, on) => {
    const next = new Set(selected);
    for (const permission of group.permissions) {
      if (!selectable(permission)) continue;
      if (on) next.add(permission);
      else next.delete(permission);
    }
    onChange(PERMISSION_GROUPS.flatMap((g) => g.permissions).filter((p) => next.has(p)));
  };

  return (
    <div
      className="space-y-3"
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          {value.length} permission{value.length === 1 ? '' : 's'} selected
        </p>
        {!readOnly && (
          <p className="text-xs text-slate-500">
            Permissions you do not hold yourself cannot be added.
          </p>
        )}
      </div>
      {error && (
        <p id={errorId} className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {PERMISSION_GROUPS.map((group) => {
          const count = group.permissions.filter((p) => selected.has(p)).length;
          const groupSelectable = group.permissions.some(selectable);
          return (
            <fieldset
              key={group.resource}
              className="rounded-lg border border-slate-200 p-3"
              disabled={readOnly}
            >
              <legend className="sr-only">{group.label}</legend>
              <div className="mb-2 flex items-center justify-between">
                {readOnly ? (
                  <span className="text-sm font-semibold text-slate-900">{group.label}</span>
                ) : (
                  <GroupToggle
                    label={group.label}
                    checked={count === group.permissions.length}
                    indeterminate={count > 0 && count < group.permissions.length}
                    disabled={!groupSelectable}
                    onChange={(event) => toggleGroup(group, event.target.checked)}
                  />
                )}
                <span className="text-xs text-slate-500">
                  {count}/{group.permissions.length}
                </span>
              </div>
              <ul className="space-y-1.5">
                {group.permissions.map((permission) => {
                  const { label, description } = describePermission(permission);
                  const enabled = selectable(permission);
                  return (
                    <li key={permission}>
                      <label
                        className={cn(
                          'flex items-start gap-2 rounded-md px-1 py-0.5 text-sm',
                          !enabled && !readOnly && 'opacity-60',
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={selected.has(permission)}
                          disabled={!enabled}
                          onChange={() => toggle(permission)}
                          className="mt-0.5 size-4 shrink-0 accent-brand-600"
                        />
                        <span>
                          <span className="font-medium text-slate-800">{label}</span>
                          <span className="block text-xs text-slate-500">
                            {description}
                            <code className="ml-1 text-[11px] text-slate-400">{permission}</code>
                            {reserved(permission) && (
                              <span className="block text-amber-700">
                                Only the Super Admin and Admin roles can have this.
                              </span>
                            )}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          );
        })}
      </div>
    </div>
  );
}
