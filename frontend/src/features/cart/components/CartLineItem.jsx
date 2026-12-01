import { useState } from 'react';
import { Link } from 'react-router';
import QuantitySelector from '../../../components/ui/QuantitySelector.jsx';
import { cn } from '../../../lib/cn.js';
import { formatMoney } from '../../../lib/formatMoney.js';
import ShopImage from '../../../components/ui/ShopImage.jsx';

const TONE = {
  unavailable: 'text-red-700',
  out_of_stock: 'text-red-700',
  insufficient_stock: 'text-amber-800',
  price_changed: 'text-amber-800',
};

/** What the server says needs attention on this line (stock, price, availability). */
export function LineIssues({ issues, currency }) {
  if (!issues?.length) return null;
  return (
    <ul className="space-y-0.5 text-xs">
      {issues.map((issue) => (
        <li key={issue.code} className={TONE[issue.code] ?? 'text-stone-700'}>
          {issue.message}
          {issue.code === 'price_changed' && (
            <>
              {' '}
              (was {formatMoney(issue.previousPrice, currency)}, now{' '}
              {formatMoney(issue.currentPrice, currency)})
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * One cart line (drawer and cart page). Every figure comes from the API. Quantity changes and
 * removal call `onQuantity` / `onRemove`, which resolve to `{ ok, error }`; while one runs the
 * controls are disabled, so rapid clicks cannot send overlapping changes, and a refusal (for
 * example not enough stock) is shown on the line.
 */
export default function CartLineItem({
  item,
  currency,
  onQuantity,
  onRemove,
  onNavigate,
  size = 'sm',
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const href = `/products/${item.slug}`;
  const name = item.name ?? item.sku;

  const run = async (action) => {
    setPending(true);
    setError(null);
    const result = await action();
    setPending(false);
    if (!result.ok) setError(result.error?.message ?? 'That did not work. Please try again.');
  };

  const remove = (
    <button
      type="button"
      onClick={() => run(() => onRemove(item))}
      disabled={pending}
      aria-label={`Remove ${name} from bag`}
      className="text-xs text-stone-600 underline underline-offset-4 hover:text-stone-900 disabled:opacity-50"
    >
      Remove
    </button>
  );

  return (
    <li className={cn('flex gap-4 py-5', pending && 'opacity-70')} aria-busy={pending || undefined}>
      <Link
        to={href}
        onClick={onNavigate}
        className={cn('shrink-0', size === 'lg' ? 'w-24 sm:w-28' : 'w-20')}
        tabIndex={-1}
        aria-hidden="true"
      >
        {item.image ? (
          <ShopImage
            src={item.image.url}
            sizes="128px"
            maxWidth={384}
            alt=""
            className="aspect-4/5 w-full bg-canvas object-cover"
          />
        ) : (
          <span className="block aspect-4/5 w-full bg-canvas" />
        )}
      </Link>
      <div className="flex flex-1 flex-col justify-between gap-3">
        <div className="flex justify-between gap-3 text-sm">
          <div className="space-y-1">
            <Link
              to={href}
              onClick={onNavigate}
              className="font-medium text-stone-900 hover:underline"
            >
              {name}
            </Link>
            {item.variantLabel && <p className="text-xs text-stone-500">{item.variantLabel}</p>}
            {size === 'lg' && <p className="text-xs text-stone-500">SKU {item.sku}</p>}
            {item.available && (
              <p className="text-xs text-stone-600">
                {formatMoney(item.unitPrice, currency)} each
                {item.stockLeft !== null &&
                  item.stockLeft !== undefined &&
                  item.issues.length === 0 && (
                    <span className="text-amber-800"> · Only {item.stockLeft} left</span>
                  )}
              </p>
            )}
            <LineIssues issues={item.issues} currency={currency} />
          </div>
          {item.available && (
            <p className="shrink-0 text-stone-900">{formatMoney(item.lineTotal, currency)}</p>
          )}
        </div>
        <div className="flex items-center justify-between gap-3">
          {item.available && item.maxQuantity > 0 ? (
            <QuantitySelector
              size="sm"
              label={`Quantity of ${name}`}
              value={item.quantity}
              max={Math.max(item.maxQuantity, 1)}
              disabled={pending}
              onChange={(quantity) => run(() => onQuantity(item, quantity))}
            />
          ) : (
            <span className="text-xs text-stone-600">Quantity {item.quantity}</span>
          )}
          {remove}
        </div>
        {error && (
          <p role="alert" className="text-xs text-red-700">
            {error}
          </p>
        )}
      </div>
    </li>
  );
}
