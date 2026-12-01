import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { staffInviteBody } from '@shop/shared/schemas/staff';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Dialog from '../../../components/ui/Dialog.jsx';
import Input from '../../../components/ui/Input.jsx';
import Select from '../../../components/ui/Select.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useInviteStaffMutation } from '../api/staffApi.js';
import { useNotify } from '../useNotify.js';
import { assignRoleBlocker } from '../staffRules.js';

const EMPTY = { name: '', email: '', roleId: '' };

/**
 * Invite form (POST /admin/staff). `roles` comes from GET /admin/roles (needs `role:read`);
 * roles the user may not assign are listed but disabled, and the API checks again.
 */
export default function InviteStaffDialog({ open, onClose, roles, rolesUnavailable }) {
  const { user } = usePermissions();
  const notify = useNotify();
  const [invite, { isLoading, error, reset: resetMutation }] = useInviteStaffMutation();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm({ resolver: zodResolver(staffInviteBody), defaultValues: EMPTY });

  const close = () => {
    reset(EMPTY);
    resetMutation();
    onClose();
  };

  const onSubmit = async (values) => {
    const result = await invite(values);
    if (!result.error) {
      notify({ message: `Invitation sent to ${values.email}.` });
      close();
      return;
    }
    const { code } = result.error;
    if (code === ERROR_CODES.EMAIL_IN_USE) {
      setError('email', {
        type: 'server',
        message: 'This email address is already used by an account.',
      });
    } else if (code === ERROR_CODES.ROLE_NOT_FOUND) {
      setError('roleId', {
        type: 'server',
        message: 'This role no longer exists. Choose another.',
      });
    } else {
      applyServerErrors(result.error, setError, ['name', 'email', 'roleId']);
    }
  };

  const fieldErrorCodes = new Set([
    ERROR_CODES.EMAIL_IN_USE,
    ERROR_CODES.ROLE_NOT_FOUND,
    ERROR_CODES.VALIDATION_ERROR,
  ]);
  const formError = error && !fieldErrorCodes.has(error.code) ? error : null;

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Invite staff"
      description="They receive an email with a link to set their password. The link is valid for 72 hours."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="invite-staff-form"
            loading={isLoading}
            disabled={rolesUnavailable}
          >
            Send invitation
          </Button>
        </>
      }
    >
      <form
        id="invite-staff-form"
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="space-y-4"
      >
        {formError && (
          <Alert tone="error">
            {formError.code === ERROR_CODES.EMAIL_NOT_CONFIGURED
              ? 'Email sending is not configured on the server, so no invitation was created.'
              : formError.message}
          </Alert>
        )}
        <Input
          label="Full name"
          autoComplete="off"
          data-autofocus
          error={errors.name?.message}
          {...register('name')}
        />
        <Input
          label="Email"
          type="email"
          autoComplete="off"
          error={errors.email?.message}
          {...register('email')}
        />
        {rolesUnavailable ? (
          <Alert tone="warning" title="Roles are not available">
            Choosing a role requires permission to view roles. Ask a Super Admin to send this
            invitation.
          </Alert>
        ) : (
          <Select
            label="Role"
            error={errors.roleId?.message ? 'Choose a role' : undefined}
            hint="Only roles whose permissions you hold can be assigned."
            {...register('roleId')}
          >
            <option value="">Choose a role…</option>
            {roles.map((role) => {
              const blocker = assignRoleBlocker(user, role);
              return (
                <option key={role.id} value={role.id} disabled={Boolean(blocker)}>
                  {role.name}
                  {blocker ? ' (not available)' : ''}
                </option>
              );
            })}
          </Select>
        )}
      </form>
    </Dialog>
  );
}
