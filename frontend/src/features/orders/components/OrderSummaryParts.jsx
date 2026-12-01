import { cn } from '../../../lib/cn.js';
import { formatMoney } from '../../../lib/formatMoney.js';
import { ORDER_STATUS_LABELS, statusTone } from '../orderLabels.js';
import ShopImage from '../../../components/ui/ShopImage.jsx';

const TONES = {
  amber: 'bg-amber-50 text-amber-900 ring-amber-200',
  blue: 'bg-sky-50 text-sky-900 ring-sky-200',
  green: 'bg-green-50 text-green-900 ring-green-200',
  red: 'bg-red-50 text-red-900 ring-red-200',
};

export function OrderStatusBadge({ status, labels = ORDER_STATUS_LABELS, className }) {
  return (
    <span
      className={cn(
        'inline-flex items-center px-2 py-0.5 text-xs font-medium ring-1',
        TONES[statusTone(status)],
        className,
      )}
    >
      {labels[status] ?? status}
    </span>
  );
}

/** Items of an order or a quote: snapshot names, options, quantities and server prices. */
export function OrderItemsList({ items, currency }) {
  return (
    <ul className="divide-y divide-stone-200">
      {items.map((item) => (
        <li key={item.sku} className="flex gap-4 py-4">
          <div className="w-16 shrink-0">
            {item.image ? (
              <ShopImage
                src={item.image.url}
                sizes="96px"
                maxWidth={256}
                alt=""
                className="aspect-4/5 w-full bg-canvas object-cover"
              />
            ) : (
              <span className="block aspect-4/5 w-full bg-canvas" />
            )}
          </div>
          <div className="flex flex-1 justify-between gap-3 text-sm">
            <div className="space-y-0.5">
              <p className="font-medium text-stone-900">{item.name}</p>
              {item.variantLabel && <p className="text-xs text-stone-500">{item.variantLabel}</p>}
              <p className="text-xs text-stone-500">
                {item.quantity} × {formatMoney(item.unitPrice, currency)}
              </p>
            </div>
            <p className="shrink-0">{formatMoney(item.lineTotal, currency)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Subtotal, discount, tax, shipping, total, exactly as the server calculated them. A null
 * shipping total means "not chosen yet".
 */
export function TotalsList({ totals }) {
  const money = (value) => formatMoney(value, totals.currency);
  return (
    <dl className="space-y-2 text-sm">
      <div className="flex justify-between">
        <dt>Subtotal</dt>
        <dd>{money(totals.subtotal)}</dd>
      </div>
      {totals.discountTotal > 0 && (
        <div className="flex justify-between">
          <dt>Discount</dt>
          <dd>−{money(totals.discountTotal)}</dd>
        </div>
      )}
      <div className="flex justify-between">
        <dt>Shipping</dt>
        <dd>
          {totals.shippingTotal === null
            ? 'Choose delivery'
            : totals.shippingTotal === 0
              ? 'Free'
              : money(totals.shippingTotal)}
        </dd>
      </div>
      {totals.taxTotal > 0 && (
        <div className="flex justify-between">
          <dt>Tax</dt>
          <dd>{money(totals.taxTotal)}</dd>
        </div>
      )}
      <div className="flex justify-between border-t border-stone-200 pt-3 text-base font-medium">
        <dt>Total</dt>
        <dd>{totals.grandTotal === null ? '—' : money(totals.grandTotal)}</dd>
      </div>
    </dl>
  );
}
