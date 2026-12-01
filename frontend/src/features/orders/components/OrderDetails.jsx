import { useState } from 'react';
import { Link } from 'react-router';
import { ORDER_LIMITS } from '@shop/shared/constants/commerce';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import ConfirmDialog from '../../../components/ui/ConfirmDialog.jsx';
import Textarea from '../../../components/ui/Textarea.jsx';
import { AddressLines } from '../../account/components/AddressCard.jsx';
import PaymentPanel from '../../payments/components/PaymentPanel.jsx';
import {
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  deliveryEstimate,
  formatOrderDate,
  formatOrderDateTime,
} from '../orderLabels.js';
import { useCancelMyOrderMutation } from '../ordersApi.js';
import CourierTracking from './CourierTracking.jsx';
import { OrderItemsList, OrderStatusBadge, TotalsList } from './OrderSummaryParts.jsx';

const BY = { customer: 'You', staff: 'The store', system: 'Automatically' };

function CancelOrder({ order, guestKey }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState(false);
  const [cancel, { isLoading, error, reset }] = useCancelMyOrderMutation();

  const confirm = async () => {
    const result = await cancel({
      orderNumber: order.orderNumber,
      reason: reason.trim(),
      guestKey,
    });
    if (!result.error) {
      setOpen(false);
      setDone(true);
    }
  };

  if (done) return <Alert tone="success">Your order has been cancelled.</Alert>;
  if (!order.canCancel) return null;
  return (
    <>
      <Button variant="secondary" className="rounded-none" onClick={() => setOpen(true)}>
        Cancel order
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => {
          setOpen(false);
          reset();
        }}
        onConfirm={confirm}
        title={`Cancel order ${order.orderNumber}?`}
        description="The order will be cancelled and nothing will be charged. This cannot be undone."
        confirmLabel="Cancel order"
        loading={isLoading}
        error={error}
      >
        <Textarea
          label="Reason (optional)"
          rows={2}
          maxLength={ORDER_LIMITS.CANCEL_REASON_MAX}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </ConfirmDialog>
    </>
  );
}

/**
 * One order as its buyer sees it (from its snapshot): status history, items, delivery, payment
 * (with manual payment submission) and cancellation. Used for a customer's order and for a
 * guest order opened with its key (`guestKey`). `back`: `{ to, label }` above the title.
 */
export default function OrderDetails({ order, guestKey = null, back = null }) {
  const estimate = deliveryEstimate(order.shippingMethod);
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          {back && (
            <Link to={back.to} className="text-sm text-stone-600 underline underline-offset-4">
              {back.label}
            </Link>
          )}
          <h1 className="font-display text-2xl">Order {order.orderNumber}</h1>
          <p className="text-sm text-stone-600">Placed on {formatOrderDate(order.placedAt)}</p>
        </div>
        <OrderStatusBadge status={order.status} className="text-sm" />
      </div>

      {order.cancellation && (
        <Alert tone="info" title="This order was cancelled">
          {order.cancellation.by === 'customer' ? 'You cancelled it' : 'The store cancelled it'} on{' '}
          {formatOrderDate(order.cancellation.at)}.
          {order.cancellation.reason && ` Reason: ${order.cancellation.reason}`}
        </Alert>
      )}

      <CourierTracking courier={order.courier} />

      <section aria-labelledby="history-title" className="space-y-3">
        <h2 id="history-title" className="font-medium">
          Status
        </h2>
        <ol className="space-y-2 border-l border-stone-300 pl-4 text-sm">
          {order.statusHistory.map((h, index) => (
            <li key={index}>
              <span className="font-medium">{ORDER_STATUS_LABELS[h.to] ?? h.to}</span>{' '}
              <span className="text-stone-600">
                · {formatOrderDateTime(h.at)} · {BY[h.by] ?? h.by}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="items-title">
        <h2 id="items-title" className="font-medium">
          Items ({order.itemCount})
        </h2>
        <OrderItemsList items={order.items} currency={order.totals.currency} />
      </section>

      <div className="grid gap-8 sm:grid-cols-2">
        <section aria-labelledby="delivery-title" className="space-y-2">
          <h2 id="delivery-title" className="font-medium">
            Delivery
          </h2>
          <AddressLines address={order.shippingAddress} />
          <p className="text-sm text-stone-600">
            {order.shippingMethod.name}
            {estimate && ` · ${estimate}`}
          </p>
          {order.deliveryInstructions && (
            <p className="text-sm text-stone-600">Instructions: {order.deliveryInstructions}</p>
          )}
        </section>
        <section aria-labelledby="payment-title" className="space-y-2">
          <h2 id="payment-title" className="font-medium">
            Payment
          </h2>
          <p className="text-sm text-stone-600">
            {order.paymentMethodName ??
              PAYMENT_METHOD_LABELS[order.paymentMethod] ??
              order.paymentMethod}{' '}
            · {PAYMENT_STATUS_LABELS[order.paymentStatus] ?? order.paymentStatus}
          </p>
          <TotalsList totals={order.totals} />
        </section>
      </div>

      {order.customerNote && (
        <p className="text-sm text-stone-600">Your note: {order.customerNote}</p>
      )}
      <PaymentPanel order={order} guestKey={guestKey} />
      <CancelOrder key={order.status} order={order} guestKey={guestKey} />
    </div>
  );
}
