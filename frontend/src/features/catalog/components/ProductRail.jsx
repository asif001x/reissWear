import { Link } from 'react-router';
import ErrorState from '../../../components/common/ErrorState.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import { ProductGrid, ProductGridSkeleton } from './ProductGrid.jsx';

/** A titled row of products (home page sections, related products). */
export default function ProductRail({
  title,
  eyebrow,
  viewAll,
  products,
  isLoading,
  error,
  onRetry,
}) {
  const headingId = `rail-${title.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <section aria-labelledby={headingId} className="space-y-8">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          {eyebrow && (
            <p className="text-xs font-semibold tracking-[0.2em] text-brand-600 uppercase">
              {eyebrow}
            </p>
          )}
          <h2 id={headingId} className="font-display text-3xl text-stone-900 sm:text-4xl">
            {title}
          </h2>
        </div>
        {viewAll && (
          <Link
            to={viewAll.to}
            className="group inline-flex shrink-0 items-center gap-1 text-sm font-medium text-stone-900 underline-offset-4 hover:underline"
          >
            {viewAll.label}
            <Icon
              name="arrowRight"
              className="size-4 transition-transform group-hover:translate-x-0.5"
            />
          </Link>
        )}
      </div>

      {isLoading && <ProductGridSkeleton count={4} label={`Loading ${title.toLowerCase()}…`} />}
      {error && (
        <ErrorState
          title={`Couldn't load ${title.toLowerCase()}`}
          error={error}
          onRetry={onRetry}
        />
      )}
      {!isLoading && !error && products?.length > 0 && <ProductGrid products={products} />}
      {!isLoading && !error && products?.length === 0 && (
        <p className="text-sm text-stone-600">Nothing to show here yet.</p>
      )}
    </section>
  );
}
