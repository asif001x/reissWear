import { cn } from '../../../lib/cn.js';
import { formatMoney } from '../../../lib/formatMoney.js';

/**
 * Price with an optional compare-at price, or a range ("৳1,250 – ৳1,450") when variants differ.
 * Screen readers hear which number is which.
 */
export default function Price({ price, maxPrice, compareAtPrice, size = 'md', className }) {
  const isRange = maxPrice !== undefined && maxPrice !== null && maxPrice > price;
  const onSale = !isRange && compareAtPrice > price;
  return (
    <p
      className={cn('flex items-baseline gap-2', size === 'lg' ? 'text-2xl' : 'text-lg', className)}
    >
      <span className={cn('font-medium', onSale ? 'text-clay-600' : 'text-stone-900')}>
        {onSale && <span className="sr-only">Sale price </span>}
        {isRange ? (
          <>
            <span className="sr-only">From </span>
            {formatMoney(price)}
            <span aria-hidden="true"> – </span>
            <span className="sr-only"> to </span>
            {formatMoney(maxPrice)}
          </>
        ) : (
          formatMoney(price)
        )}
      </span>
      {onSale && (
        <s className={cn('text-stone-500', size === 'lg' ? 'text-lg' : 'text-base')}>
          <span className="sr-only">Original price </span>
          {formatMoney(compareAtPrice)}
        </s>
      )}
    </p>
  );
}
