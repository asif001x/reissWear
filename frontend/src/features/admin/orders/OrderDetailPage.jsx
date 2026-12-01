import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ORDER_LIMITS } from '@shop/shared/constants/commerce';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Button from '../../../components/ui/Button.jsx';
import ConfirmDialog from '../../../components/ui/ConfirmDialog.jsx';
import Textarea from '../../../components/ui/Textarea.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { countryName } from '../../../lib/countries.js';
import { formatMoney } from '../../../lib/formatMoney.js';
import { TotalsList } from '../../orders/components/OrderSummaryParts.jsx';
import {
  ADMIN_ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  TRANSITION_LABELS,
  deliveryEstimate,
} from '../../orders/orderLabels.js';
import {
  useAddOrderNoteMutation,
  useCancelAdminOrderMutation,
  useChangeOrderStatusMutation,
  useGetAdminOrderQuery,
  useRecordOrderPaymentMutation,
} from '../api/ordersApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import { AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import AdminTable from '../components/AdminTable.jsx';
import DetailList from '../components/DetailList.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { Time } from '../format.jsx';
import { useNotify } from '../useNotify.js';
import CourierCard from './CourierCard.jsx';
import { OrderStatusPill, PaymentStatusPill } from './OrderBadges.jsx';

const ACTORS = { customer: 'Customer', staff: 'Staff', system: 'System' };

/**
 * One dialog for every order action. `kind`: { type: 'status', status } | { type: 'cancel' } |
 * { type: 'payment' }. A reason is required to cancel; the other notes are optional.
 */
function ActionDialog({ order, kind, onClose }) {
  const notify = useNotify();
  const [text, setText] = useState('');
  const [changeStatus, statusState] = useChangeOrderStatusMutation();
  const [cancelOrder, cancelState] = useCancelAdminOrderMutation();
  const [recordPayment, paymentState] = useRecordOrderPaymentMutation();
  const [localError, setLocalError] = useState(null);

  const config = {
    status: {
      title: `${TRANSITION_LABELS[kind.status] ?? 'Change status'}?`,
      description: `${order.orderNumber} will change from "${ADMIN_ORDER_STATUS_LABELS[order.status]}" to "${ADMIN_ORDER_STATUS_LABELS[kind.status]}". The customer sees the new status.`,
      confirm: TRANSITION_LABELS[kind.status] ?? 'Change status',
      tone: 'primary',
      label: 'Note for the team (optional)',
      state: statusState,
      run: () => changeStatus({ orderId: order.id, status: kind.status, note: text.trim() }),
      done: 'Order status updated.',
    },
    cancel: {
      title: `Cancel ${order.orderNumber}?`,
      description:
        'The order is cancelled and its items go back into stock. The customer sees that the store cancelled it. This cannot be undone.',
      confirm: 'Cancel order',
      tone: 'danger',
      label: 'Reason (required, staff only)',
      state: cancelState,
      run: () => cancelOrder({ orderId: order.id, reason: text.trim() }),
      done: 'Order cancelled and restocked.',
    },
    payment: {
      title: 'Record cash payment?',
      description: `Confirms that ${formatMoney(order.totals.grandTotal, order.totals.currency)} was collected on delivery. No money is moved by the shop.`,
      confirm: 'Record payment',
      tone: 'primary',
      label: 'Note (optional)',
      state: paymentState,
      run: () => recordPayment({ orderId: order.id, note: text.trim() }),
      done: 'Payment recorded.',
    },
  }[kind.type];

  const confirm = async () => {
    if (kind.type === 'cancel' && text.trim().length < 3) {
      setLocalError({ message: 'Give a reason (at least 3 characters).' });
      return;
    }
    setLocalError(null);
    const result = await config.run();
    if (!result.error) {
      notify({ tone: 'success', message: config.done });
      onClose();
    }
  };

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={confirm}
      title={config.title}
      description={config.description}
      confirmLabel={config.confirm}
      tone={config.tone}
      loading={config.state.isLoading}
      error={localError ?? config.state.error}
    >
      <Textarea
        label={config.label}
        rows={2}
        maxLength={ORDER_LIMITS.CANCEL_REASON_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    </ConfirmDialog>
  );
}

function NotesCard({ order, canNote }) {
  const notify = useNotify();
  const [body, setBody] = useState('');
  const [addNote, { isLoading, error }] = useAddOrderNoteMutation();
  const submit = async (event) => {
    event.preventDefault();
    if (!body.trim()) return;
    const result = await addNote({ orderId: order.id, body: body.trim() });
    if (!result.error) {
      setBody('');
      notify({ tone: 'success', message: 'Note added.' });
    }
  };
  return (
    <AdminCard title="Internal notes" description="Visible to staff only, never to the customer.">
      <div className="space-y-4">
        {canNote && (
          <form onSubmit={submit} className="space-y-2">
            <Textarea
              label="Add a note"
              rows={2}
              maxLength={ORDER_LIMITS.INTERNAL_NOTE_MAX}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              error={error?.message}
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              loading={isLoading}
              disabled={!body.trim()}
            >
              Add note
            </Button>
          </form>
        )}
        {order.internalNotes.length === 0 ? (
          <p className="text-sm text-slate-500">No notes yet.</p>
        ) : (
          <ul className="space-y-3">
            {order.internalNotes.map((note) => (
              <li key={note.id} className="rounded-md bg-slate-50 p-3 text-sm">
                <p className="whitespace-pre-line text-slate-900">{note.body}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {note.author?.name ?? 'Staff'} · <Time value={note.at} />
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AdminCard>
  );
}

const itemColumns = (currency) => [
  {
    key: 'item',
    header: 'Item',
    render: (i) => (
      <div className="flex items-center gap-3">
        {i.image ? (
          <img src={i.image.url} alt="" className="size-10 rounded object-cover" />
        ) : (
          <span className="size-10 rounded bg-slate-100" />
        )}
        <div>
          <p className="font-medium text-slate-900">{i.name}</p>
          <p className="text-xs text-slate-500">
            {i.sku}
            {i.variantLabel && ` · ${i.variantLabel}`}
          </p>
        </div>
      </div>
    ),
  },
  { key: 'unit', header: 'Unit price', render: (i) => formatMoney(i.unitPrice, currency) },
  { key: 'qty', header: 'Qty', render: (i) => i.quantity },
  { key: 'total', header: 'Line total', render: (i) => formatMoney(i.lineTotal, currency) },
];

function OrderView({ orderId }) {
  const { can } = usePermissions();
  const { data: order, error, isLoading, refetch } = useGetAdminOrderQuery(orderId);
  const [dialog, setDialog] = useState(null);

  if (isLoading) return <AdminLoadingState label="Loading order…" />;
  if (error) {
    return (
      <AdminErrorState
        title="Could not load this order"
        error={error}
        onRetry={refetch}
        notFound={{
          title: 'Order not found',
          description: 'It may have been mistyped, or the link is out of date.',
        }}
      />
    );
  }

  const { actions } = order;
  const canUpdate = can(PERMISSIONS.ORDER_UPDATE);
  const a = order.shippingAddress;
  const estimate = deliveryEstimate(order.shippingMethod);
  return (
    <>
      <AdminPageHeader
        title={`Order ${order.orderNumber}`}
        breadcrumbs={[
          { label: 'Dashboard', to: '/admin' },
          { label: 'Orders', to: '/admin/orders' },
          { label: order.orderNumber },
        ]}
        actions={
          <>
            {canUpdate &&
              actions.transitions.map((status) => (
                <Button key={status} onClick={() => setDialog({ type: 'status', status })}>
                  {TRANSITION_LABELS[status] ?? status}
                </Button>
              ))}
            {canUpdate && actions.canRecordPayment && (
              <Button variant="secondary" onClick={() => setDialog({ type: 'payment' })}>
                Record payment
              </Button>
            )}
            {can(PERMISSIONS.ORDER_CANCEL) && actions.canCancel && (
              <Button variant="danger" onClick={() => setDialog({ type: 'cancel' })}>
                Cancel order
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2 pt-1 text-sm text-slate-600">
          <OrderStatusPill status={order.status} />
          <PaymentStatusPill status={order.paymentStatus} />
          <span>
            Placed <Time value={order.placedAt} />
          </span>
        </div>
      </AdminPageHeader>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <AdminCard title="Items" flush>
            <AdminTable
              caption="Order items"
              columns={itemColumns(order.totals.currency)}
              rows={order.items}
              rowKey={(i) => i.sku}
            />
            <div className="border-t border-slate-200 px-5 py-4">
              <TotalsList totals={order.totals} />
            </div>
          </AdminCard>

          {order.cancellation && (
            <AdminCard title="Cancellation">
              <DetailList
                items={[
                  {
                    label: 'Cancelled by',
                    value: `${ACTORS[order.cancellation.actorType]}${order.cancellation.actor?.name ? ` (${order.cancellation.actor.name})` : ''}`,
                  },
                  { label: 'When', value: <Time value={order.cancellation.at} /> },
                  { label: 'Reason', value: order.cancellation.reason },
                  {
                    label: 'Stock returned',
                    value: order.inventoryRestoredAt ? (
                      <Time value={order.inventoryRestoredAt} />
                    ) : (
                      'No'
                    ),
                  },
                ]}
              />
            </AdminCard>
          )}

          <AdminCard title="Status history">
            <ol className="space-y-3 text-sm">
              {order.statusHistory.map((h, index) => (
                <li key={index} className="flex flex-wrap gap-x-2">
                  <span className="font-medium text-slate-900">
                    {h.from ? `${ADMIN_ORDER_STATUS_LABELS[h.from]} → ` : ''}
                    {ADMIN_ORDER_STATUS_LABELS[h.to]}
                  </span>
                  <span className="text-slate-500">
                    {ACTORS[h.actorType]}
                    {h.actor?.name && ` (${h.actor.name})`} · <Time value={h.at} />
                  </span>
                  {h.note && <p className="w-full text-slate-600">“{h.note}”</p>}
                </li>
              ))}
            </ol>
          </AdminCard>

          <NotesCard order={order} canNote={can(PERMISSIONS.ORDER_NOTE)} />
        </div>

        <div className="space-y-6">
          <CourierCard order={order} canUpdate={canUpdate} canRead={can(PERMISSIONS.ORDER_READ)} />
          <AdminCard title={order.customer.isGuest ? 'Customer (guest, no account)' : 'Customer'}>
            <DetailList
              items={[
                { label: 'Name', value: order.customer.name },
                { label: 'Email', value: order.customer.email ?? 'Not given' },
                { label: 'Phone', value: order.customer.phone },
              ]}
            />
            {order.customerNote && (
              <p className="mt-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
                Customer note: {order.customerNote}
              </p>
            )}
          </AdminCard>
          <AdminCard title="Delivery">
            <address className="text-sm leading-relaxed text-slate-700 not-italic">
              <span className="font-medium text-slate-900">{a.fullName}</span>
              <br />
              {a.line1}
              {a.line2 && (
                <>
                  <br />
                  {a.line2}
                </>
              )}
              {a.area && (
                <>
                  <br />
                  {a.area}
                </>
              )}
              <br />
              {a.city}, {a.state}
              {a.postalCode ? ` ${a.postalCode}` : ''}
              <br />
              {countryName(a.country)}
              <br />
              {a.phone}
            </address>
            <p className="mt-3 text-sm text-slate-700">
              {order.shippingMethod.name} ·{' '}
              {formatMoney(order.shippingMethod.fee, order.totals.currency)}
              {estimate && ` · ${estimate}`}
            </p>
            {order.deliveryInstructions && (
              <p className="mt-2 text-sm text-slate-600">
                Instructions: {order.deliveryInstructions}
              </p>
            )}
          </AdminCard>
          <AdminCard title="Payment">
            <DetailList
              items={[
                {
                  label: 'Method',
                  value: order.paymentMethodName ?? PAYMENT_METHOD_LABELS[order.paymentMethod],
                },
                ...(order.payment.transactionId
                  ? [{ label: 'Transaction ID', value: order.payment.transactionId }]
                  : []),
                ...(order.paymentKind === 'manual'
                  ? [
                      {
                        label: 'Submissions',
                        value: (
                          <Link
                            className="text-brand-700 underline underline-offset-4"
                            to={`/admin/payments?q=${order.orderNumber}`}
                          >
                            View payment submissions
                          </Link>
                        ),
                      },
                    ]
                  : []),
                { label: 'Status', value: <PaymentStatusPill status={order.paymentStatus} /> },
                {
                  label: 'Recorded',
                  value: order.payment.paidAt ? (
                    <>
                      <Time value={order.payment.paidAt} />
                      {order.payment.recordedBy?.name && ` by ${order.payment.recordedBy.name}`}
                    </>
                  ) : null,
                },
                { label: 'Note', value: order.payment.note },
              ]}
            />
          </AdminCard>
        </div>
      </div>

      {dialog && (
        <ActionDialog
          key={`${dialog.type}-${dialog.status ?? ''}`}
          order={order}
          kind={dialog}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

/** /admin/orders/:orderId (needs `order:read`; each action needs its own permission). */
export default function OrderDetailPage() {
  const { orderId } = useParams();
  return (
    <PermissionGuard permission={PERMISSIONS.ORDER_READ}>
      <OrderView orderId={orderId} />
    </PermissionGuard>
  );
}
