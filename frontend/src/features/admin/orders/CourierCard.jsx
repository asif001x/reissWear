import { useState } from 'react';
import {
  COURIER_SUBMISSION_STATUSES as S,
  steadfastStatusLabel,
} from '@shop/shared/constants/courier';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import ConfirmDialog from '../../../components/ui/ConfirmDialog.jsx';
import { formatMoney } from '../../../lib/formatMoney.js';
import {
  useLazyGetCourierFraudCheckQuery,
  useReconcileCourierMutation,
  useRefreshCourierStatusMutation,
  useSendToSteadfastMutation,
} from '../api/ordersApi.js';
import AdminCard from '../components/AdminCard.jsx';
import { Pill } from '../components/AdminStatusBadge.jsx';
import DetailList from '../components/DetailList.jsx';
import { Time } from '../format.jsx';
import { useNotify } from '../useNotify.js';

const SOURCES = {
  submission: 'when sent',
  webhook: 'Steadfast update',
  refresh: 'refreshed',
  reconcile: 'checked',
};

const toneOf = (status) => {
  if (status === 'delivered') return 'green';
  if (['cancelled', 'partial_delivered', 'hold', 'unknown'].includes(status)) return 'amber';
  return 'blue';
};

export function CourierStatusPill({ status }) {
  if (!status) return null;
  return <Pill tone={toneOf(status)}>{steadfastStatusLabel(status)}</Pill>;
}

/** Steadfast's phone history for the order's number: information only, never a decision. */
function FraudCheck({ orderId }) {
  const [check, { data, error, isFetching }] = useLazyGetCourierFraudCheckQuery();
  return (
    <div className="space-y-2 border-t border-slate-100 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-slate-900">Phone history (Steadfast)</p>
        <Button variant="secondary" size="sm" loading={isFetching} onClick={() => check(orderId)}>
          Check phone
        </Button>
      </div>
      {error && <Alert tone="error">{error.message}</Alert>}
      {data && (
        <div className="text-sm text-slate-700">
          <p>
            {data.phone}: {data.totalParcels} parcels, {data.delivered} delivered, {data.cancelled}{' '}
            cancelled
            {data.reports !== null && `, ${data.reports} fraud report(s)`}.
          </p>
          <p className="text-xs text-slate-500">
            Courier-provided data from Steadfast, for information only. It does not block the order.
            All zeros can also mean Steadfast has no history to share for this number.
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * The order's Steadfast panel: send (with the amount to collect and what blocks it), the
 * consignment and its status history, refresh, and "check with Steadfast" after an unclear
 * send. The API decides everything again; buttons follow `order.courierActions`.
 */
export default function CourierCard({ order, canUpdate, canRead }) {
  const notify = useNotify();
  const [confirming, setConfirming] = useState(false);
  const [send, sendState] = useSendToSteadfastMutation();
  const [refresh, refreshState] = useRefreshCourierStatusMutation();
  const [reconcile, reconcileState] = useReconcileCourierMutation();
  const actions = order.courierActions;
  const courier = order.courier;
  const currency = order.totals.currency;
  if (!actions) return null;
  const status = courier?.submissionStatus ?? null;
  const error = refreshState.error ?? reconcileState.error;

  const runSend = async () => {
    const result = await send({ orderId: order.id });
    if (!result.error) {
      setConfirming(false);
      notify({ tone: 'success', message: 'Sent to Steadfast. The order is now shipped.' });
    }
  };
  const runRefresh = async () => {
    const result = await refresh({ orderId: order.id });
    if (!result.error) notify({ tone: 'success', message: 'Courier status updated.' });
  };
  const runReconcile = async () => {
    const result = await reconcile({ orderId: order.id });
    if (!result.error) {
      notify({
        tone: 'success',
        message:
          result.data.courier?.submissionStatus === S.SUBMITTED
            ? 'Steadfast has the parcel: it is now linked to this order.'
            : 'Steadfast has no parcel for this order. You can send it again.',
      });
    }
  };

  return (
    <AdminCard
      title="Courier (Steadfast)"
      actions={
        courier?.deliveryStatus ? <CourierStatusPill status={courier.deliveryStatus} /> : null
      }
    >
      <div className="space-y-4 text-sm">
        {!actions.configured && (
          <Alert tone="info">
            Steadfast is not configured on the server (API key and secret key in the backend
            environment).
          </Alert>
        )}
        {actions.configured && !actions.enabled && status !== S.SUBMITTED && (
          <Alert tone="info">The Steadfast integration is turned off (Settings → Courier).</Alert>
        )}
        {error && <Alert tone="error">{error.message}</Alert>}

        {status === S.SUBMITTED ? (
          <>
            {courier.needsAttention && (
              <Alert tone="warning" title="Needs attention">
                Steadfast reports “{steadfastStatusLabel(courier.deliveryStatus)}”. Nothing was
                changed automatically: no cancellation, restock or refund. Decide what to do.
              </Alert>
            )}
            <DetailList
              items={[
                { label: 'Consignment ID', value: courier.consignmentId },
                {
                  label: 'Tracking code',
                  value: courier.trackingUrl ? (
                    <a
                      href={courier.trackingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-brand-700 underline underline-offset-4"
                    >
                      {courier.trackingCode}
                    </a>
                  ) : (
                    (courier.trackingCode ?? 'Not given')
                  ),
                },
                {
                  label: 'Courier status',
                  value: courier.deliveryStatus ? (
                    <CourierStatusPill status={courier.deliveryStatus} />
                  ) : (
                    'Not reported yet'
                  ),
                },
                {
                  label: 'Amount to collect',
                  value: formatMoney(courier.codAmount ?? 0, currency),
                },
                {
                  label: 'Sent',
                  value: courier.submittedAt ? (
                    <>
                      <Time value={courier.submittedAt} />
                      {courier.attemptedBy?.name && ` by ${courier.attemptedBy.name}`}
                    </>
                  ) : null,
                },
                {
                  label: 'Last synced',
                  value: courier.lastSyncedAt ? <Time value={courier.lastSyncedAt} /> : 'Never',
                },
              ]}
            />
            {courier.history.length > 0 && (
              <ol aria-label="Courier status history" className="space-y-1">
                {[...courier.history].reverse().map((h, index) => (
                  <li key={index} className="flex flex-wrap gap-x-2 text-slate-600">
                    <span className="font-medium text-slate-900">
                      {steadfastStatusLabel(h.status)}
                    </span>
                    <span>
                      {SOURCES[h.source] ?? h.source} · <Time value={h.at} />
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {canUpdate && actions.canRefresh && (
              <Button
                variant="secondary"
                size="sm"
                loading={refreshState.isLoading}
                onClick={runRefresh}
              >
                Refresh status
              </Button>
            )}
          </>
        ) : (
          <>
            {status === S.UNCERTAIN && (
              <Alert tone="warning" title="No clear answer from Steadfast">
                {courier.lastError?.message ??
                  'The parcel may have been created. Check with Steadfast before sending again.'}
              </Alert>
            )}
            {status === S.PENDING && <Alert tone="info">Being sent to Steadfast…</Alert>}
            {status === S.FAILED && courier.lastError && (
              <Alert tone="error" title="Last send was refused">
                {courier.lastError.message}
              </Alert>
            )}
            <p className="text-slate-700">
              Steadfast will collect{' '}
              <strong className="text-slate-900">{formatMoney(actions.codAmount, currency)}</strong>
              {actions.codAmount === 0 ? ' (already paid).' : ' on delivery.'}
            </p>
            {actions.problems.length > 0 && (
              <div>
                <p className="font-medium text-slate-900">Cannot be sent yet:</p>
                <ul className="list-disc space-y-1 pl-5 text-slate-600">
                  {actions.problems.map((p) => (
                    <li key={p.code}>{p.message}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {canUpdate && actions.canSend && (
                <Button onClick={() => setConfirming(true)}>Send to Steadfast</Button>
              )}
              {canUpdate && actions.canReconcile && (
                <Button
                  variant="secondary"
                  loading={reconcileState.isLoading}
                  onClick={runReconcile}
                >
                  Check with Steadfast
                </Button>
              )}
            </div>
          </>
        )}

        {canRead && actions.configured && <FraudCheck orderId={order.id} />}
      </div>

      {confirming && (
        <ConfirmDialog
          open
          onClose={() => {
            setConfirming(false);
            sendState.reset();
          }}
          onConfirm={runSend}
          title={`Send ${order.orderNumber} to Steadfast?`}
          description={`Steadfast creates a parcel for ${order.shippingAddress.fullName} (${order.shippingAddress.phone}) and collects ${formatMoney(actions.codAmount, currency)} on delivery. The order becomes Shipped.`}
          confirmLabel="Send to Steadfast"
          loading={sendState.isLoading}
          error={sendState.error}
        />
      )}
    </AdminCard>
  );
}
