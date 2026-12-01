import { useState } from 'react';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Checkbox from '../../../components/ui/Checkbox.jsx';
import ConfirmDialog from '../../../components/ui/ConfirmDialog.jsx';
import Dialog from '../../../components/ui/Dialog.jsx';
import Input from '../../../components/ui/Input.jsx';
import Select from '../../../components/ui/Select.jsx';
import Textarea from '../../../components/ui/Textarea.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { ACCOUNT_TYPE_LABELS } from '../../orders/orderLabels.js';
import {
  useCreatePaymentMethodMutation,
  useDeletePaymentMethodMutation,
  useListPaymentMethodsQuery,
  useReorderPaymentMethodsMutation,
  useUpdatePaymentMethodMutation,
} from '../api/paymentsApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import { Pill } from '../components/AdminStatusBadge.jsx';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { useNotify } from '../useNotify.js';

const SCREENSHOT_LABELS = { none: 'Not accepted', optional: 'Optional', required: 'Required' };

const isGateway = (m) => m?.kind === 'gateway';

/** Why customers do not see an enabled-or-not method at checkout (null: they do). */
function checkoutNote(m) {
  if (m.checkout?.offered) return null;
  switch (m.checkout?.reason) {
    case 'gateway_not_integrated':
      return 'Automatic gateway payments are not integrated. This method cannot be enabled and is never shown at checkout.';
    case 'missing_account':
      return 'Enabled, but not shown at checkout until a receiving account number is entered.';
    default:
      return 'Not shown at checkout while disabled.';
  }
}

const toForm = (m) => ({
  code: m?.code ?? '',
  displayName: m?.displayName ?? '',
  description: m?.description ?? '',
  instructions: m?.instructions ?? '',
  accountNumber: m?.accountNumber ?? '',
  accountName: m?.accountName ?? '',
  accountType: m?.accountType ?? '',
  requireTransactionId: m?.requireTransactionId ?? true,
  requireSenderPhone: m?.requireSenderPhone ?? true,
  screenshotPolicy: m?.screenshotPolicy ?? 'optional',
});

/**
 * Only the fields an admin may send for this method: COD has no account or submission rules,
 * a gateway only a name and description.
 */
function toBody(form, { builtIn, gateway, creating }) {
  const named = { displayName: form.displayName.trim(), description: form.description.trim() };
  if (gateway) return named;
  const common = { ...named, instructions: form.instructions.trim() };
  if (builtIn) return common;
  return {
    ...(creating && { code: form.code.trim().toLowerCase() }),
    ...common,
    accountNumber: form.accountNumber.trim(),
    accountName: form.accountName.trim(),
    accountType: form.accountType || null,
    requireTransactionId: form.requireTransactionId,
    requireSenderPhone: form.requireSenderPhone,
    screenshotPolicy: form.screenshotPolicy,
  };
}

function MethodDialog({ method, onClose }) {
  const notify = useNotify();
  const [form, setForm] = useState(() => toForm(method));
  const [create, createState] = useCreatePaymentMethodMutation();
  const [update, updateState] = useUpdatePaymentMethodMutation();
  const state = method ? updateState : createState;
  const builtIn = Boolean(method?.builtIn);
  const gateway = isGateway(method);
  const set = (key) => (e) =>
    setForm((f) => ({
      ...f,
      [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value,
    }));
  const fieldError = (key) => state.error?.details?.find((d) => d.path === `body.${key}`)?.message;

  const submit = async (event) => {
    event.preventDefault();
    const body = toBody(form, { builtIn, gateway, creating: !method });
    const result = method ? await update({ methodId: method.id, ...body }) : await create(body);
    if (!result.error) {
      notify({
        tone: 'success',
        message: method ? 'Payment method saved.' : 'Payment method created.',
      });
      onClose();
    }
  };

  return (
    <Dialog
      open
      onClose={state.isLoading ? () => {} : onClose}
      title={method ? `Edit ${method.displayName}` : 'New manual payment method'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={state.isLoading}>
            Cancel
          </Button>
          <Button type="submit" form="payment-method-form" loading={state.isLoading}>
            {method ? 'Save' : 'Create'}
          </Button>
        </>
      }
    >
      <form id="payment-method-form" noValidate onSubmit={submit} className="space-y-4">
        {state.error && <Alert tone="error">{state.error.message}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Display name"
            value={form.displayName}
            onChange={set('displayName')}
            error={fieldError('displayName')}
          />
          {!method && (
            <Input
              label="Code"
              hint="Lowercase, e.g. rocket. Cannot be changed later."
              value={form.code}
              onChange={set('code')}
              error={fieldError('code')}
            />
          )}
        </div>
        <Input
          label="Short description (optional)"
          value={form.description}
          onChange={set('description')}
          error={fieldError('description')}
        />
        {gateway ? (
          <Alert tone="info">
            {method.displayName} is an automatic payment gateway. Its integration is not implemented
            yet, so it stays disabled and has no account or submission settings.
          </Alert>
        ) : (
          <Textarea
            label="Instructions shown to customers"
            rows={4}
            value={form.instructions}
            onChange={set('instructions')}
            error={fieldError('instructions')}
          />
        )}
        {!builtIn && !gateway && (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <Input
                label="Receiving account number"
                hint="Customers only see the method once this is entered."
                value={form.accountNumber}
                onChange={set('accountNumber')}
                error={fieldError('accountNumber')}
              />
              <Input
                label="Account name (optional)"
                value={form.accountName}
                onChange={set('accountName')}
                error={fieldError('accountName')}
              />
              <Select label="Account type" value={form.accountType} onChange={set('accountType')}>
                <option value="">Not shown</option>
                {Object.entries(ACCOUNT_TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700">Customers must provide</legend>
              <Checkbox checked={form.requireTransactionId} onChange={set('requireTransactionId')}>
                Transaction ID
              </Checkbox>
              <Checkbox checked={form.requireSenderPhone} onChange={set('requireSenderPhone')}>
                Sender phone number
              </Checkbox>
            </fieldset>
            <Select
              label="Payment screenshot"
              value={form.screenshotPolicy}
              onChange={set('screenshotPolicy')}
              error={fieldError('screenshotPolicy')}
            >
              {Object.entries(SCREENSHOT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </>
        )}
      </form>
    </Dialog>
  );
}

function Methods() {
  const notify = useNotify();
  const { can } = usePermissions();
  const { data, error, isLoading, refetch } = useListPaymentMethodsQuery();
  const [update, updateState] = useUpdatePaymentMethodMutation();
  const [reorder, reorderState] = useReorderPaymentMethodsMutation();
  const [remove, removeState] = useDeletePaymentMethodMutation();
  const [editing, setEditing] = useState(null); // method, or 'new'
  const [deleting, setDeleting] = useState(null);
  const [actionError, setActionError] = useState(null);
  const canUpdate = can(PERMISSIONS.PAYMENT_METHOD_UPDATE);

  const toggle = async (m) => {
    setActionError(null);
    const result = await update({
      methodId: m.id,
      status: m.status === 'active' ? 'inactive' : 'active',
    });
    if (result.error) setActionError(result.error);
    else
      notify({
        tone: 'success',
        message: `${m.displayName} ${m.status === 'active' ? 'disabled' : 'enabled'}.`,
      });
  };
  const move = async (index, delta) => {
    const ids = data.map((m) => m.id);
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
    const result = await reorder(ids);
    if (result.error) setActionError(result.error);
  };
  const confirmDelete = async () => {
    const result = await remove(deleting.id);
    if (result.error) setActionError(result.error);
    else notify({ tone: 'success', message: `${deleting.displayName} deleted.` });
    setDeleting(null);
  };

  return (
    <>
      <AdminPageHeader
        title="Payment methods"
        description="Where customers send money for manual payments, and what they must submit. No gateway is connected: staff verify every manual payment in Payments."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Payment methods' }]}
        actions={
          can(PERMISSIONS.PAYMENT_METHOD_CREATE) && (
            <Button onClick={() => setEditing('new')}>New method</Button>
          )
        }
      />
      {actionError && (
        <Alert tone="error" className="mb-4">
          {actionError.message}
        </Alert>
      )}
      <AdminCard flush>
        {isLoading ? (
          <AdminLoadingState label="Loading payment methods…" />
        ) : error ? (
          <div className="p-4">
            <AdminErrorState
              title="Could not load payment methods"
              error={error}
              onRetry={refetch}
            />
          </div>
        ) : data.length === 0 ? (
          <AdminEmptyState
            icon="card"
            title="No payment methods"
            description="Run the seed or add a method."
          />
        ) : (
          <ul aria-label="Payment methods" className="divide-y divide-slate-100">
            {data.map((m, index) => (
              <li key={m.id} className="flex flex-wrap items-start gap-4 p-4">
                <div className="min-w-0 flex-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">{m.displayName}</span>
                    <span className="font-mono text-xs text-slate-500">{m.code}</span>
                    <Pill tone={m.status === 'active' ? 'green' : 'slate'}>
                      {m.status === 'active' ? 'Enabled' : 'Disabled'}
                    </Pill>
                    {m.builtIn && <Pill tone="blue">Cash on delivery</Pill>}
                    {isGateway(m) && (
                      <Pill tone="amber">
                        {m.integrated ? 'Gateway' : 'Gateway · not integrated'}
                      </Pill>
                    )}
                  </div>
                  {!m.builtIn && !isGateway(m) && (
                    <p className="mt-1 text-slate-600">
                      {m.accountNumber ? (
                        <>
                          Account <span className="font-mono">{m.accountNumber}</span>
                          {m.accountType && ` (${ACCOUNT_TYPE_LABELS[m.accountType]})`}
                        </>
                      ) : (
                        <span className="text-amber-700">No receiving account yet</span>
                      )}
                      {' · '}TrxID {m.requireTransactionId ? 'required' : 'optional'} · sender phone{' '}
                      {m.requireSenderPhone ? 'required' : 'optional'} · screenshot{' '}
                      {SCREENSHOT_LABELS[m.screenshotPolicy].toLowerCase()}
                    </p>
                  )}
                  {checkoutNote(m) && (
                    <p
                      className={`mt-1 ${m.status === 'active' || isGateway(m) ? 'text-amber-700' : 'text-slate-500'}`}
                    >
                      {checkoutNote(m)}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-slate-500">
                    Used by {m.usage.orders} {m.usage.orders === 1 ? 'order' : 'orders'} ·{' '}
                    {m.usage.submissions} {m.usage.submissions === 1 ? 'submission' : 'submissions'}
                  </p>
                </div>
                {canUpdate && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Move ${m.displayName} up`}
                      disabled={index === 0 || reorderState.isLoading}
                      onClick={() => move(index, -1)}
                    >
                      ↑
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Move ${m.displayName} down`}
                      disabled={index === data.length - 1 || reorderState.isLoading}
                      onClick={() => move(index, 1)}
                    >
                      ↓
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setEditing(m)}>
                      Edit
                    </Button>
                    {/* An unintegrated gateway can only be switched off (the API refuses it too). */}
                    {(!isGateway(m) || m.integrated || m.status === 'active') && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={
                          updateState.isLoading && updateState.originalArgs?.methodId === m.id
                        }
                        onClick={() => toggle(m)}
                      >
                        {m.status === 'active' ? 'Disable' : 'Enable'}
                      </Button>
                    )}
                    {!m.builtIn &&
                      !isGateway(m) &&
                      can(PERMISSIONS.PAYMENT_METHOD_DELETE) &&
                      m.usage.orders + m.usage.submissions === 0 && (
                        <Button size="sm" variant="danger" onClick={() => setDeleting(m)}>
                          Delete
                        </Button>
                      )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </AdminCard>
      {editing && (
        <MethodDialog
          method={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          onConfirm={confirmDelete}
          title={`Delete ${deleting.displayName}?`}
          description="It was never used, so nothing else changes."
          confirmLabel="Delete"
          loading={removeState.isLoading}
        />
      )}
    </>
  );
}

/** /admin/payment-methods (needs `payment_method:read`; changes need create/update/delete). */
export default function PaymentMethodsPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.PAYMENT_METHOD_READ}>
      <Methods />
    </PermissionGuard>
  );
}
