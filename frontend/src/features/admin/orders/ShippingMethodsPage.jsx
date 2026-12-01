import { useState } from 'react';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Dialog from '../../../components/ui/Dialog.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import Input from '../../../components/ui/Input.jsx';
import Select from '../../../components/ui/Select.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { formatMoney } from '../../../lib/formatMoney.js';
import { deliveryEstimate } from '../../orders/orderLabels.js';
import {
  useCreateShippingMethodMutation,
  useListShippingMethodsQuery,
  useUpdateShippingMethodMutation,
} from '../api/ordersApi.js';
import { moneyInput, moneyLabel, parseMoney } from '../catalogue/money.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import { Pill } from '../components/AdminStatusBadge.jsx';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import AdminTable from '../components/AdminTable.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { useNotify } from '../useNotify.js';

const toForm = (m) => ({
  code: m?.code ?? '',
  name: m?.name ?? '',
  description: m?.description ?? '',
  fee: moneyInput(m?.fee ?? null),
  freeOverAmount: moneyInput(m?.freeOverAmount ?? null),
  countries: (m?.countries ?? []).join(', '),
  estimatedDaysMin: m?.estimatedDaysMin ?? '',
  estimatedDaysMax: m?.estimatedDaysMax ?? '',
  status: m?.status ?? 'active',
  sortOrder: m?.sortOrder ?? 0,
});

const days = (value) => (value === '' ? null : Number(value));

/** Form values → request body. Amounts are typed as "4.99" and sent as minor units. */
function toBody(form) {
  return {
    code: form.code.trim(),
    name: form.name.trim(),
    description: form.description.trim(),
    fee: parseMoney(form.fee) ?? Number.NaN,
    freeOverAmount: parseMoney(form.freeOverAmount) ?? null,
    countries: form.countries
      .split(/[\s,]+/)
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean),
    estimatedDaysMin: days(form.estimatedDaysMin),
    estimatedDaysMax: days(form.estimatedDaysMax),
    status: form.status,
    sortOrder: Number(form.sortOrder) || 0,
  };
}

function MethodDialog({ method, onClose }) {
  const notify = useNotify();
  const [form, setForm] = useState(() => toForm(method));
  const [create, createState] = useCreateShippingMethodMutation();
  const [update, updateState] = useUpdateShippingMethodMutation();
  const state = method ? updateState : createState;
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const fieldError = (key) =>
    state.error?.details?.find(
      (d) => d.path === `body.${key}` || d.path?.startsWith(`body.${key}.`),
    )?.message;

  const submit = async (event) => {
    event.preventDefault();
    const body = toBody(form);
    const result = method ? await update({ id: method.id, changes: body }) : await create(body);
    if (!result.error) {
      notify({
        tone: 'success',
        message: method ? 'Shipping method saved.' : 'Shipping method created.',
      });
      onClose();
    }
  };

  return (
    <Dialog
      open
      onClose={state.isLoading ? () => {} : onClose}
      title={method ? `Edit ${method.name}` : 'New shipping method'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={state.isLoading}>
            Cancel
          </Button>
          <Button type="submit" form="shipping-method-form" loading={state.isLoading}>
            {method ? 'Save' : 'Create'}
          </Button>
        </>
      }
    >
      <form id="shipping-method-form" noValidate onSubmit={submit} className="space-y-4">
        {state.error && !state.error.details?.length && (
          <Alert tone="error">{state.error.message}</Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Name" value={form.name} onChange={set('name')} error={fieldError('name')} />
          <Input
            label="Code"
            hint="Lowercase, used by checkout (e.g. standard)."
            value={form.code}
            onChange={set('code')}
            error={fieldError('code')}
          />
        </div>
        <Input
          label="Description (optional)"
          value={form.description}
          onChange={set('description')}
          error={fieldError('description')}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label={moneyLabel('Fee')}
            inputMode="decimal"
            value={form.fee}
            onChange={set('fee')}
            error={fieldError('fee')}
          />
          <Input
            label={moneyLabel('Free from order subtotal, optional')}
            inputMode="decimal"
            value={form.freeOverAmount}
            onChange={set('freeOverAmount')}
            error={fieldError('freeOverAmount')}
          />
        </div>
        <Input
          label="Countries (optional)"
          hint="Two-letter codes separated by commas, e.g. BD. Empty: every country."
          value={form.countries}
          onChange={set('countries')}
          error={fieldError('countries')}
        />
        <div className="grid gap-4 sm:grid-cols-4">
          <Input
            label="Earliest (days)"
            type="number"
            min={0}
            value={form.estimatedDaysMin}
            onChange={set('estimatedDaysMin')}
            error={fieldError('estimatedDaysMin')}
          />
          <Input
            label="Latest (days)"
            type="number"
            min={0}
            value={form.estimatedDaysMax}
            onChange={set('estimatedDaysMax')}
            error={fieldError('estimatedDaysMax')}
          />
          <Input
            label="Position"
            type="number"
            min={0}
            value={form.sortOrder}
            onChange={set('sortOrder')}
            error={fieldError('sortOrder')}
          />
          <Select label="Status" value={form.status} onChange={set('status')}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </div>
      </form>
    </Dialog>
  );
}

function ShippingMethods() {
  const { can } = usePermissions();
  const canManage = can(PERMISSIONS.SHIPPING_MANAGE);
  const { data, error, isLoading, refetch } = useListShippingMethodsQuery();
  const [editing, setEditing] = useState(null); // null | 'new' | method

  const columns = [
    {
      key: 'name',
      header: 'Method',
      render: (m) => (
        <div>
          <p className="font-medium text-slate-900">{m.name}</p>
          <p className="text-xs text-slate-500">{m.code}</p>
        </div>
      ),
    },
    {
      key: 'fee',
      header: 'Fee',
      render: (m) => (
        <div>
          <p>{m.fee === 0 ? 'Free' : formatMoney(m.fee)}</p>
          {m.freeOverAmount !== null && (
            <p className="text-xs text-slate-500">Free from {formatMoney(m.freeOverAmount)}</p>
          )}
        </div>
      ),
    },
    {
      key: 'countries',
      header: 'Countries',
      className: 'hidden md:table-cell',
      render: (m) => (m.countries.length ? m.countries.join(', ') : 'All'),
    },
    {
      key: 'estimate',
      header: 'Delivery',
      className: 'hidden md:table-cell',
      render: (m) => deliveryEstimate(m) ?? '—',
    },
    {
      key: 'status',
      header: 'Status',
      render: (m) => (
        <Pill tone={m.status === 'active' ? 'green' : 'slate'}>
          {m.status === 'active' ? 'Active' : 'Inactive'}
        </Pill>
      ),
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: <span className="sr-only">Actions</span>,
            render: (m) => (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setEditing(m)}
                aria-label={`Edit ${m.name}`}
              >
                Edit
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <AdminPageHeader
        title="Shipping"
        description="Delivery options offered at checkout. Fees are calculated by the server and copied into each order."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Shipping' }]}
        actions={
          canManage && (
            <Button onClick={() => setEditing('new')}>
              <Icon name="plus" className="size-4" />
              New method
            </Button>
          )
        }
      />
      <AdminCard flush>
        {isLoading ? (
          <AdminLoadingState label="Loading shipping methods…" />
        ) : error ? (
          <div className="p-4">
            <AdminErrorState
              title="Could not load shipping methods"
              error={error}
              onRetry={refetch}
            />
          </div>
        ) : data.length === 0 ? (
          <AdminEmptyState
            icon="truck"
            title="No shipping methods yet"
            description="Customers cannot check out until at least one active method exists."
          />
        ) : (
          <AdminTable caption="Shipping methods" columns={columns} rows={data} />
        )}
      </AdminCard>
      {editing && (
        <MethodDialog
          key={editing === 'new' ? 'new' : editing.id}
          method={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

/** /admin/shipping (needs `shipping:read`; changes need `shipping:manage`). */
export default function ShippingMethodsPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.SHIPPING_READ}>
      <ShippingMethods />
    </PermissionGuard>
  );
}
