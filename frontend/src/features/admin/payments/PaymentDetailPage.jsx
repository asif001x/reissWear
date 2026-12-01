import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { PAYMENT_LIMITS, OPEN_SUBMISSION_STATUSES } from '@shop/shared/constants/commerce';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import ConfirmDialog from '../../../components/ui/ConfirmDialog.jsx';
import Textarea from '../../../components/ui/Textarea.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { config } from '../../../lib/config.js';
import { formatMoney } from '../../../lib/formatMoney.js';
import { ACCOUNT_TYPE_LABELS } from '../../orders/orderLabels.js';
import {
  useApprovePaymentMutation,
  useGetAdminPaymentQuery,
  useRejectPaymentMutation,
  useStartPaymentReviewMutation,
} from '../api/paymentsApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import { AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import DetailList from '../components/DetailList.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { Time } from '../format.jsx';
import { OrderStatusPill, PaymentStatusPill } from '../orders/OrderBadges.jsx';
import { SubmissionStatusPill } from './PaymentBadges.jsx';

function DecisionDialog({ kind, payment, onClose }) {
  const [approve, approveState] = useApprovePaymentMutation();
  const [reject, rejectState] = useRejectPaymentMutation();
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const isReject = kind === 'reject';
  const state = isReject ? rejectState : approveState;

  const confirm = async () => {
    setError(null);
    if (isReject && text.trim().length < 3) {
      setError({ message: 'Tell the customer what was wrong (at least 3 characters).' });
      return;
    }
    const result = isReject
      ? await reject({ paymentId: payment.id, reason: text.trim() })
      : await approve({ paymentId: payment.id, ...(text.trim() && { note: text.trim() }) });
    if (result.error) setError(result.error);
    else onClose();
  };

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={confirm}
      tone={isReject ? 'danger' : 'primary'}
      title={isReject ? 'Reject this payment?' : 'Approve this payment?'}
      description={
        isReject
          ? 'The customer sees your reason and can submit corrected details.'
          : `Only approve after you have found ${formatMoney(payment.amount, payment.currency)} with transaction ID ${payment.transactionId ?? '(see screenshot)'} in the ${payment.method.displayName} account ${payment.method.accountNumber}. The order becomes paid.`
      }
      confirmLabel={isReject ? 'Reject payment' : 'Approve payment'}
      loading={state.isLoading}
      error={error}
    >
      <Textarea
        label={isReject ? 'Reason (shown to the customer)' : 'Note (optional, staff only)'}
        rows={3}
        maxLength={isReject ? PAYMENT_LIMITS.REJECTION_REASON_MAX : 300}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </ConfirmDialog>
  );
}

function PaymentView() {
  const { paymentId } = useParams();
  const { can } = usePermissions();
  const { data, error, isLoading, refetch } = useGetAdminPaymentQuery(paymentId);
  const [startReview, reviewState] = useStartPaymentReviewMutation();
  const [dialog, setDialog] = useState(null);

  if (isLoading) return <AdminLoadingState label="Loading payment…" />;
  if (error) {
    return (
      <AdminErrorState
        title={error.status === 404 ? 'Payment not found' : 'Could not load this payment'}
        error={error}
        onRetry={error.status === 404 ? undefined : refetch}
      />
    );
  }
  const { payment, order, history, sameTransactionId } = data;
  const open = OPEN_SUBMISSION_STATUSES.includes(payment.status);
  const mismatch = order && order.totals.grandTotal !== payment.amount;

  return (
    <>
      <AdminPageHeader
        title={`Payment for ${payment.orderNumber}`}
        description={`${payment.method.displayName} · attempt ${payment.attempt}`}
        breadcrumbs={[
          { label: 'Dashboard', to: '/admin' },
          { label: 'Payments', to: '/admin/payments' },
          { label: payment.orderNumber },
        ]}
        actions={
          open && (
            <div className="flex flex-wrap gap-2">
              {payment.status === 'submitted' && can(PERMISSIONS.PAYMENT_VERIFY) && (
                <Button
                  variant="secondary"
                  loading={reviewState.isLoading}
                  onClick={() => startReview({ paymentId: payment.id })}
                >
                  Start review
                </Button>
              )}
              {can(PERMISSIONS.PAYMENT_REJECT) && (
                <Button variant="danger" onClick={() => setDialog('reject')}>
                  Reject
                </Button>
              )}
              {can(PERMISSIONS.PAYMENT_VERIFY) && (
                <Button onClick={() => setDialog('approve')}>Approve</Button>
              )}
            </div>
          )
        }
      />
      {reviewState.error && <Alert tone="error">{reviewState.error.message}</Alert>}
      {sameTransactionId.length > 0 && (
        <Alert tone="warning" title="This transaction ID was submitted before">
          {sameTransactionId.map((s) => (
            <span key={s.id} className="block">
              <Link className="underline" to={`/admin/payments/${s.id}`}>
                {s.orderNumber}
              </Link>{' '}
              · {s.status} · <Time value={s.submittedAt} />
            </span>
          ))}
        </Alert>
      )}
      {mismatch && (
        <Alert tone="warning">
          The order total is now {formatMoney(order.totals.grandTotal, order.totals.currency)}; this
          submission was for {formatMoney(payment.amount, payment.currency)}.
        </Alert>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <AdminCard title="Submitted details">
            <DetailList
              items={[
                { label: 'Status', value: <SubmissionStatusPill status={payment.status} /> },
                {
                  label: 'Amount',
                  value: (
                    <strong className="tabular-nums">
                      {formatMoney(payment.amount, payment.currency)}
                    </strong>
                  ),
                },
                {
                  label: 'Transaction ID',
                  value: payment.transactionId ? (
                    <span className="font-mono">{payment.transactionId}</span>
                  ) : (
                    '—'
                  ),
                },
                { label: 'Sender phone', value: payment.senderPhone ?? '—' },
                { label: 'Reference', value: payment.reference || '—' },
                { label: 'Submitted', value: <Time value={payment.submittedAt} /> },
                {
                  label: 'Paid to',
                  value: `${payment.method.displayName} ${payment.method.accountNumber}${
                    payment.method.accountType
                      ? ` (${ACCOUNT_TYPE_LABELS[payment.method.accountType]})`
                      : ''
                  }`,
                },
                ...(payment.decidedBy
                  ? [
                      {
                        label: payment.status === 'verified' ? 'Verified by' : 'Decided by',
                        value: (
                          <>
                            {payment.decidedBy.name} · <Time value={payment.decidedAt} />
                          </>
                        ),
                      },
                    ]
                  : []),
                ...(payment.rejectionReason
                  ? [{ label: 'Rejection reason', value: payment.rejectionReason }]
                  : []),
                ...(payment.verificationNote
                  ? [{ label: 'Staff note', value: payment.verificationNote }]
                  : []),
              ]}
            />
          </AdminCard>
          {payment.screenshot && (
            <AdminCard title="Screenshot">
              <a
                href={`${config.apiUrl}/admin/payments/${payment.id}/screenshot`}
                target="_blank"
                rel="noreferrer"
              >
                <img
                  src={`${config.apiUrl}/admin/payments/${payment.id}/screenshot`}
                  alt={`Payment screenshot for ${payment.orderNumber}`}
                  className="max-h-[32rem] w-auto rounded border border-slate-200"
                />
              </a>
            </AdminCard>
          )}
          <AdminCard title="Submission history">
            <ol className="space-y-4 text-sm">
              {history.map((h) => (
                <li key={h.id} className="border-b border-slate-100 pb-3 last:border-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <SubmissionStatusPill status={h.status} />
                    <span className="font-medium">Attempt {h.attempt}</span>
                    <span className="font-mono text-xs">{h.transactionId ?? '—'}</span>
                    {h.id !== payment.id && (
                      <Link className="text-brand-700 underline" to={`/admin/payments/${h.id}`}>
                        Open
                      </Link>
                    )}
                  </div>
                  <ul className="mt-1 space-y-0.5 text-slate-600">
                    {h.statusHistory.map((e) => (
                      <li key={`${e.to}-${e.at}`}>
                        {e.to.replace('_', ' ')} · <Time value={e.at} />
                        {e.actor?.name && ` · ${e.actor.name}`}
                        {e.actorType === 'customer' && ' · customer'}
                        {e.note && ` · “${e.note}”`}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </AdminCard>
        </div>
        <div className="space-y-6">
          {order && (
            <AdminCard title="Order">
              <DetailList
                items={[
                  {
                    label: 'Order',
                    value: can(PERMISSIONS.ORDER_READ) ? (
                      <Link className="text-brand-700 underline" to={`/admin/orders/${order.id}`}>
                        {order.orderNumber}
                      </Link>
                    ) : (
                      order.orderNumber
                    ),
                  },
                  { label: 'Status', value: <OrderStatusPill status={order.status} /> },
                  { label: 'Payment', value: <PaymentStatusPill status={order.paymentStatus} /> },
                  {
                    label: 'Order total',
                    value: formatMoney(order.totals.grandTotal, order.totals.currency),
                  },
                  { label: 'Placed', value: <Time value={order.placedAt} /> },
                ]}
              />
            </AdminCard>
          )}
          <AdminCard title={payment.customer.isGuest ? 'Customer (guest, no account)' : 'Customer'}>
            <DetailList
              items={[
                { label: 'Name', value: payment.customer.name },
                { label: 'Email', value: payment.customer.email ?? 'Not given' },
                ...(order?.customer.phone ? [{ label: 'Phone', value: order.customer.phone }] : []),
              ]}
            />
          </AdminCard>
        </div>
      </div>
      {dialog && <DecisionDialog kind={dialog} payment={payment} onClose={() => setDialog(null)} />}
    </>
  );
}

/** /admin/payments/:paymentId (needs `payment:read`; decisions need verify/reject). */
export default function PaymentDetailPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.PAYMENT_READ}>
      <PaymentView />
    </PermissionGuard>
  );
}
