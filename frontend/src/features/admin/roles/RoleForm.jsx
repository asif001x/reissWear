import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { roleCreateBody } from '@shop/shared/schemas/roles';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Input from '../../../components/ui/Input.jsx';
import { describePermission, resourceLabel } from '../labels.js';
import RolePermissionSelector from './RolePermissionSelector.jsx';
import { missingPermissions } from './roleUtils.js';

export function RoleErrorAlert({ error }) {
  if (!error) return null;
  const missing = missingPermissions(error);
  return (
    <Alert
      tone="error"
      title={
        error.code === ERROR_CODES.ESCALATION_FORBIDDEN ||
        error.code === ERROR_CODES.PERMISSION_RESERVED
          ? 'Not allowed'
          : undefined
      }
    >
      <p>{error.message}</p>
      {error.code === ERROR_CODES.ESCALATION_FORBIDDEN && missing.length > 0 && (
        <ul className="mt-2 list-disc pl-5">
          {missing.map((permission) => {
            const [resource] = permission.split(':');
            return (
              <li key={permission}>
                {resourceLabel(resource)}: {describePermission(permission).label}
              </li>
            );
          })}
        </ul>
      )}
    </Alert>
  );
}

/**
 * Name, description and permissions, validated with the shared `roleCreateBody`.
 * `lockName` (system roles) shows the name read-only. `onSubmit(values, setError)` returns the
 * error to display (or null).
 */
export default function RoleForm({
  defaultValues = { name: '', description: '', permissions: [] },
  original = [],
  roleSlug = null,
  lockName = false,
  submitLabel,
  onSubmit,
  onCancel,
  isLoading,
  formError,
}) {
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(roleCreateBody), defaultValues });

  return (
    <form
      noValidate
      onSubmit={handleSubmit((values) => onSubmit(values, setError))}
      className="space-y-6"
    >
      <RoleErrorAlert error={formError} />
      <div className="grid gap-4 md:grid-cols-2">
        <Input
          label="Name"
          // readOnly, not disabled: react-hook-form drops disabled fields from the values.
          readOnly={lockName}
          className={lockName ? 'bg-slate-50 text-slate-600' : undefined}
          hint={
            lockName ? 'System roles cannot be renamed.' : 'Shown to staff and in the audit log.'
          }
          error={errors.name?.message}
          {...register('name')}
        />
        <Input
          label="Description"
          hint="Optional, up to 300 characters."
          error={errors.description?.message}
          {...register('description')}
        />
      </div>
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-900">Permissions</h2>
        <Controller
          name="permissions"
          control={control}
          render={({ field }) => (
            <RolePermissionSelector
              value={field.value}
              onChange={field.onChange}
              original={original}
              roleSlug={roleSlug}
              error={errors.permissions?.message}
            />
          )}
        />
      </div>
      <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end">
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={isLoading}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
