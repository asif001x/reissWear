import { Link } from 'react-router';
import { ORDER_STATUSES } from '@shop/shared/constants/commerce';
import Icon from '../../../components/ui/Icon.jsx';
import { cn } from '../../../lib/cn.js';
import { formatMoney } from '../../../lib/formatMoney.js';
import {
  ORDER_STATUS_LABELS,
  formatOrderDate,
  formatOrderDateTime,
} from '../../orders/orderLabels.js';

const S = ORDER_STATUSES;
// The usual path of an order; a cancelled order shows where it stopped instead.
const STEPS = [S.PENDING, S.CONFIRMED, S.PROCESSING, S.SHIPPED, S.DELIVERED];

/**
 * Status-only view of an order placed with an account, found by number + phone without
 * signing in (POST /orders/guest/lookup → `tracking`). Only what the API sends: number, date,
 * status with dates, item count, total and paid / unpaid. The full order needs signing in.
 */
export default function OrderTrackingStatus({ tracking, onReset }) {
  const reachedAt = new Map(tracking.statusHistory.map((h) => [h.status, h.at]));
  const cancelled = tracking.status === S.CANCELLED;
  const current = STEPS.indexOf(tracking.status);
  const shown = cancelled ? [...STEPS.filter((s) => reachedAt.has(s)), S.CANCELLED] : STEPS;

  return (
    <section aria-labelledby="tracking-title" className="space-y-6 border border-stone-200 p-6">
      <div className="space-y-1">
        <p className="text-xs font-semibold tracking-[0.18em] text-brand-600 uppercase">
          Order status
        </p>
        <h2 id="tracking-title" className="font-display text-2xl">
          {ORDER_STATUS_LABELS[tracking.status] ?? tracking.status}
        </h2>
        <p className="text-sm text-stone-600">
          {tracking.orderNumber} · placed {formatOrderDate(tracking.placedAt)}
        </p>
      </div>

      <ol aria-label="Order progress" className="space-y-3">
        {shown.map((status, index) => {
          const at = reachedAt.get(status);
          const done = cancelled ? true : index <= current;
          const isCurrent = status === tracking.status;
          return (
            <li
              key={status}
              aria-current={isCurrent ? 'step' : undefined}
              className="flex items-start gap-3"
            >
              <span
                className={cn(
                  'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border',
                  status === S.CANCELLED
                    ? 'border-red-600 bg-red-600 text-white'
                    : done
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-stone-300 bg-white',
                )}
              >
                {done && (
                  <Icon name={status === S.CANCELLED ? 'close' : 'check'} className="size-3" />
                )}
              </span>
              <div className="text-sm">
                <p className={cn('font-medium', done ? 'text-stone-900' : 'text-stone-400')}>
                  {ORDER_STATUS_LABELS[status] ?? status}
                </p>
                {at && <p className="text-xs text-stone-500">{formatOrderDateTime(at)}</p>}
              </div>
            </li>
          );
        })}
      </ol>

      <dl className="grid grid-cols-3 gap-4 border-t border-stone-200 pt-4 text-sm">
        <div>
          <dt className="text-stone-500">Items</dt>
          <dd className="font-medium text-stone-900">{tracking.itemCount}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Total</dt>
          <dd className="font-medium text-stone-900">
            {formatMoney(tracking.grandTotal, tracking.currency)}
          </dd>
        </div>
        <div>
          <dt className="text-stone-500">Payment</dt>
          <dd className="font-medium text-stone-900">
            {tracking.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
          </dd>
        </div>
      </dl>

      <div className="space-y-3 border-t border-stone-200 pt-4 text-sm text-stone-600">
        <p>
          This order was placed with an account. To see the items, delivery address and payment
          details, or to cancel or pay, sign in to that account.
        </p>
        <div className="flex flex-wrap gap-4">
          <Link
            to="/login"
            state={{ from: `/account/orders/${tracking.orderNumber}` }}
            className="font-medium text-stone-900 underline underline-offset-4"
          >
            Sign in to see the full order
          </Link>
          <button type="button" onClick={onReset} className="underline underline-offset-4">
            Track another order
          </button>
        </div>
      </div>
    </section>
  );
}
