import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import ConfirmDialog from '../../../components/ui/ConfirmDialog.jsx';
import Select from '../../../components/ui/Select.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { useListRolesQuery } from '../api/rolesApi.js';
import {
  useGetStaffQuery,
  useRemoveStaffMutation,
  useResendInviteMutation,
  useUpdateStaffMutation,
} from '../api/staffApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import { Pill, RoleBadge, StaffStatusBadge } from '../components/AdminStatusBadge.jsx';
import { AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import DetailList from '../components/DetailList.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { Time } from '../format.jsx';
import { useNotify } from '../useNotify.js';
import { assignRoleBlocker, manageStaffBlocker } from '../staffRules.js';

const notFound = {
  title: 'Staff member not found',
  description: 'They may have been removed, or the invitation was cancelled.',
  action: (
    <Link to="/admin/staff" className="text-sm font-medium text-brand-700 hover:underline">
      Back to staff
    </Link>
  ),
};

/** The confirmation dialogs this page can open. */
function useConfirm() {
  const [pending, setPending] = useState(null);
  return { pending, open: setPending, close: () => setPending(null) };
}

function RoleSection({ staff, roles, canReadRoles, blocker, onRequestChange }) {
  const { user } = usePermissions();
  const [roleId, setRoleId] = useState(staff.role?.id ?? '');
  const chosen = roles.find((r) => r.id === roleId);
  const chosenBlocker = assignRoleBlocker(user, chosen);
  const changed = roleId && roleId !== staff.role?.id;

  return (
    <AdminCard title="Role" description="The role decides what this staff member can see and do.">
      <div className="space-y-3">
        <RoleBadge name={staff.role?.name} slug={staff.role?.slug} />
        {!canReadRoles ? (
          <p className="text-sm text-slate-600">
            Changing roles requires permission to view roles.
          </p>
        ) : (
          <form
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              if (changed && !chosenBlocker) onRequestChange(chosen);
            }}
          >
            <div className="flex-1">
              <Select
                label="New role"
                value={roleId}
                disabled={Boolean(blocker)}
                onChange={(event) => setRoleId(event.target.value)}
                error={changed ? (chosenBlocker ?? undefined) : undefined}
              >
                {!staff.role && <option value="">No role</option>}
                {roles.map((role) => {
                  const roleBlocker = assignRoleBlocker(user, role);
                  return (
                    <option key={role.id} value={role.id} disabled={Boolean(roleBlocker)}>
                      {role.name}
                      {roleBlocker ? ' (not available)' : ''}
                    </option>
                  );
                })}
              </Select>
            </div>
            <Button
              type="submit"
              variant="secondary"
              disabled={Boolean(blocker) || !changed || Boolean(chosenBlocker)}
            >
              Change role
            </Button>
          </form>
        )}
      </div>
    </AdminCard>
  );
}

function StaffDetail() {
  const { staffId } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();
  const { can, user } = usePermissions();
  const canReadRoles = can(PERMISSIONS.ROLE_READ);
  const { data: staff, error, isLoading, refetch } = useGetStaffQuery(staffId);
  const roles = useListRolesQuery(undefined, { skip: !canReadRoles });
  const [updateStaff, updateState] = useUpdateStaffMutation();
  const [removeStaff, removeState] = useRemoveStaffMutation();
  const [resendInvite, resendState] = useResendInviteMutation();
  const confirm = useConfirm();

  if (isLoading) return <AdminLoadingState label="Loading staff member…" />;
  if (error) {
    return (
      <AdminErrorState
        title="Could not load this staff member"
        error={error}
        onRetry={refetch}
        notFound={notFound}
      />
    );
  }

  const roleList = roles.data?.items ?? [];
  const currentRole = roleList.find((r) => r.id === staff.role?.id);
  const blocker = manageStaffBlocker(user, staff, currentRole);
  const isInvited = staff.status === 'invited';
  const isSuspended = staff.status === 'suspended';
  const isSuperAdmin = staff.role?.slug === SYSTEM_ROLES.SUPER_ADMIN;

  const closeDialog = () => {
    updateState.reset();
    removeState.reset();
    confirm.close();
  };

  const runUpdate = async (changes, message) => {
    const result = await updateStaff({ staffId, ...changes });
    if (!result.error) {
      notify({ message });
      confirm.close();
    }
  };

  const runRemove = async () => {
    const result = await removeStaff(staffId);
    if (!result.error) {
      notify({
        message: isInvited
          ? `Invitation for ${staff.email} cancelled.`
          : `${staff.name} was removed.`,
      });
      navigate('/admin/staff', { replace: true });
    }
  };

  const runResend = async () => {
    const result = await resendInvite(staffId);
    notify(
      result.error
        ? { tone: 'error', message: result.error.message }
        : { message: `A new invitation was sent to ${staff.email}.` },
    );
  };

  const dialogs = {
    role: confirm.pending?.type === 'role' && (
      <ConfirmDialog
        open
        tone="primary"
        title="Change role?"
        confirmLabel="Change role"
        onClose={closeDialog}
        onConfirm={() =>
          runUpdate(
            { roleId: confirm.pending.role.id },
            `${staff.name} now has the ${confirm.pending.role.name} role.`,
          )
        }
        loading={updateState.isLoading}
        error={updateState.error}
      >
        <p>
          {staff.name} will get the <strong>{confirm.pending.role.name}</strong> role
          {staff.role ? ` instead of ${staff.role.name}` : ''}.
        </p>
        {!isInvited && <p>They will be signed out on every device and must sign in again.</p>}
      </ConfirmDialog>
    ),
    status: confirm.pending?.type === 'status' && (
      <ConfirmDialog
        open
        tone={isSuspended ? 'primary' : 'danger'}
        title={isSuspended ? 'Reactivate this account?' : 'Suspend this account?'}
        confirmLabel={isSuspended ? 'Reactivate' : 'Suspend'}
        onClose={closeDialog}
        onConfirm={() =>
          runUpdate(
            { status: isSuspended ? 'active' : 'suspended' },
            isSuspended ? `${staff.name} can sign in again.` : `${staff.name} was suspended.`,
          )
        }
        loading={updateState.isLoading}
        error={updateState.error}
      >
        {isSuspended ? (
          <p>{staff.name} will be able to sign in again with their current role.</p>
        ) : (
          <p>
            {staff.name} will be signed out everywhere immediately and cannot sign in until the
            account is reactivated.
          </p>
        )}
      </ConfirmDialog>
    ),
    remove: confirm.pending?.type === 'remove' && (
      <ConfirmDialog
        open
        title={isInvited ? 'Cancel this invitation?' : 'Remove this staff member?'}
        confirmLabel={isInvited ? 'Cancel invitation' : 'Remove staff member'}
        onClose={closeDialog}
        onConfirm={runRemove}
        loading={removeState.isLoading}
        error={removeState.error}
      >
        {isInvited ? (
          <p>The invitation link stops working and {staff.email} can be invited again later.</p>
        ) : (
          <>
            <p>
              {staff.name} loses access to the admin and is signed out everywhere. Their history
              stays in the audit log.
            </p>
            <p>
              This cannot be undone: the email address {staff.email} stays reserved and cannot be
              invited again.
            </p>
          </>
        )}
      </ConfirmDialog>
    ),
  };

  return (
    <>
      <AdminPageHeader
        title={staff.name}
        description={staff.email}
        breadcrumbs={[
          { label: 'Dashboard', to: '/admin' },
          { label: 'Staff', to: '/admin/staff' },
          { label: staff.name },
        ]}
      >
        <div className="flex flex-wrap gap-1.5 pt-1">
          <StaffStatusBadge status={staff.status} />
          <RoleBadge name={staff.role?.name} slug={staff.role?.slug} />
          {staff.id === user?.id && <Pill>You</Pill>}
        </div>
      </AdminPageHeader>

      {blocker && (
        <Alert tone="info" className="mb-6">
          {blocker} The available actions are disabled.
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <AdminCard title="Details">
            <DetailList
              items={[
                { label: 'Email', value: staff.email },
                { label: 'Status', value: <StaffStatusBadge status={staff.status} /> },
                {
                  label: 'Last sign-in',
                  value: staff.lastLoginAt ? <Time value={staff.lastLoginAt} /> : 'Never',
                },
                { label: 'Added', value: <Time value={staff.createdAt} /> },
                { label: 'Last updated', value: <Time value={staff.updatedAt} /> },
              ]}
            />
          </AdminCard>

          {isInvited && (
            <AdminCard
              title="Invitation"
              description="The account becomes active when the invitation is accepted."
            >
              <div className="space-y-3 text-sm text-slate-700">
                {staff.invitation?.expired ? (
                  <Alert tone="warning" title="The invitation link has expired">
                    Send a new invitation so they can set up their account.
                  </Alert>
                ) : (
                  <p>
                    The link expires on <Time value={staff.invitation?.expiresAt} />.
                  </p>
                )}
                <Button
                  variant="secondary"
                  onClick={runResend}
                  loading={resendState.isLoading}
                  disabled={Boolean(blocker)}
                >
                  Resend invitation
                </Button>
                <p className="text-xs text-slate-500">
                  Sending a new invitation makes earlier links stop working.
                </p>
              </div>
            </AdminCard>
          )}

          <RoleSection
            key={staff.role?.id ?? 'none'}
            staff={staff}
            roles={roleList}
            canReadRoles={canReadRoles && !roles.error}
            blocker={blocker}
            onRequestChange={(role) => confirm.open({ type: 'role', role })}
          />
        </div>

        <div className="space-y-6">
          {!isInvited && (
            <AdminCard title="Account status">
              <div className="space-y-3 text-sm text-slate-700">
                <p>
                  {isSuspended
                    ? 'This account is suspended and cannot sign in.'
                    : 'Suspending signs them out everywhere and blocks sign-in.'}
                </p>
                {isSuperAdmin && !isSuspended && (
                  <p className="text-xs text-slate-500">
                    The last active Super Admin cannot be suspended.
                  </p>
                )}
                <Button
                  variant={isSuspended ? 'secondary' : 'danger'}
                  disabled={Boolean(blocker)}
                  onClick={() => confirm.open({ type: 'status' })}
                >
                  {isSuspended ? 'Reactivate account' : 'Suspend account'}
                </Button>
              </div>
            </AdminCard>
          )}

          {can(PERMISSIONS.AUDIT_READ) && (
            <AdminCard title="Activity">
              <div className="space-y-2 text-sm">
                <Link
                  to={`/admin/audit-logs?targetType=staff&targetId=${staff.id}`}
                  className="block font-medium text-brand-700 hover:underline"
                >
                  Events about this staff member
                </Link>
                <Link
                  to={`/admin/audit-logs?actor=${staff.id}`}
                  className="block font-medium text-brand-700 hover:underline"
                >
                  Actions by this staff member
                </Link>
              </div>
            </AdminCard>
          )}

          <AdminCard title={isInvited ? 'Cancel invitation' : 'Remove staff member'}>
            <div className="space-y-3 text-sm text-slate-700">
              <p>
                {isInvited
                  ? 'Deletes the pending account. The email can be invited again.'
                  : 'Removes admin access permanently. The audit history is kept.'}
              </p>
              <Button
                variant="danger"
                disabled={Boolean(blocker)}
                onClick={() => confirm.open({ type: 'remove' })}
              >
                {isInvited ? 'Cancel invitation' : 'Remove'}
              </Button>
            </div>
          </AdminCard>
        </div>
      </div>

      {dialogs.role}
      {dialogs.status}
      {dialogs.remove}
    </>
  );
}

/** /admin/staff/:staffId (needs `staff:manage`). */
export default function StaffDetailPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.STAFF_MANAGE}>
      <StaffDetail />
    </PermissionGuard>
  );
}
