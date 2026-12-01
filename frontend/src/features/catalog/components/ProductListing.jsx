import { useState } from 'react';
import ErrorState from '../../../components/common/ErrorState.jsx';
import Button from '../../../components/ui/Button.jsx';
import Drawer from '../../../components/ui/Drawer.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import Pagination from '../../../components/ui/Pagination.jsx';
import { PRICE_RANGES } from '../catalogParams.js';
import FilterPanel from './FilterPanel.jsx';
import { ProductGrid, ProductGridSkeleton } from './ProductGrid.jsx';
import SortSelect from './SortSelect.jsx';

const countLabel = (n) => `${n} ${n === 1 ? 'product' : 'products'}`;

const CLEAR_ALL = {
  brand: undefined,
  minPrice: undefined,
  maxPrice: undefined,
  inStock: undefined,
  onSale: undefined,
};

function ActiveFilters({ params, brands, brandLocked, onChange }) {
  const chips = [];
  if (params.brand && !brandLocked) {
    const brand = brands?.find((b) => b.slug === params.brand);
    chips.push({ key: 'brand', label: brand?.name ?? params.brand, clear: { brand: undefined } });
  }
  const range = PRICE_RANGES.find((r) => r.min === params.minPrice && r.max === params.maxPrice);
  if (params.minPrice !== undefined || params.maxPrice !== undefined) {
    chips.push({
      key: 'price',
      label: range?.label ?? 'Custom price',
      clear: { minPrice: undefined, maxPrice: undefined },
    });
  }
  if (params.inStock)
    chips.push({ key: 'stock', label: 'In stock only', clear: { inStock: undefined } });
  if (params.onSale) chips.push({ key: 'sale', label: 'On sale', clear: { onSale: undefined } });
  if (!chips.length) return null;

  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label="Active filters">
      {chips.map((chip) => (
        <li key={chip.key}>
          <button
            type="button"
            onClick={() => onChange(chip.clear)}
            aria-label={`Remove filter: ${chip.label}`}
            className="inline-flex items-center gap-1.5 border border-stone-300 px-3 py-1.5 text-xs text-stone-800 hover:border-stone-900"
          >
            {chip.label}
            <Icon name="close" className="size-3.5" />
          </button>
        </li>
      ))}
      <li>
        <button
          type="button"
          onClick={() => onChange(brandLocked ? { ...CLEAR_ALL, brand: params.brand } : CLEAR_ALL)}
          className="px-1 text-xs text-stone-600 underline underline-offset-4 hover:text-stone-900"
        >
          Clear all
        </button>
      </li>
    </ul>
  );
}

/**
 * Filterable, sortable, paginated product grid. All state comes from `params` (parsed from
 * the URL) and every change goes back through `onChange`, so the URL stays the source of truth.
 */
export default function ProductListing({
  params,
  categories,
  brands,
  brandLocked = false,
  categoryHref,
  sortOptions,
  result,
  onChange,
  hrefForPage,
  emptyState,
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { currentData, isFetching, error, refetch } = result;
  const total = currentData?.pagination.total;
  const filterPanel = (
    <FilterPanel
      categories={categories}
      brands={brandLocked ? undefined : brands}
      params={params}
      categoryHref={categoryHref}
      onChange={onChange}
    />
  );

  let content;
  if (error) {
    content = <ErrorState title="Couldn't load products" error={error} onRetry={refetch} />;
  } else if (!currentData && isFetching) {
    content = <ProductGridSkeleton count={8} className="lg:grid-cols-3" />;
  } else if (currentData && currentData.items.length === 0) {
    content = emptyState;
  } else if (currentData) {
    content = (
      <div className="space-y-14">
        <ProductGrid products={currentData.items} className="lg:grid-cols-3" />
        <Pagination
          page={currentData.pagination.page}
          totalPages={currentData.pagination.totalPages}
          hrefFor={hrefForPage}
        />
      </div>
    );
  }

  return (
    <div className="lg:grid lg:grid-cols-[13rem_1fr] lg:gap-12">
      <aside aria-label="Filters" className="hidden lg:block">
        <div className="sticky top-28">{filterPanel}</div>
      </aside>

      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-4">
          <div className="flex items-center gap-4">
            <Button
              variant="outline"
              className="rounded-none lg:hidden"
              onClick={() => setFiltersOpen(true)}
            >
              <Icon name="filter" className="size-4" />
              Filters
            </Button>
            <p className="text-sm text-stone-600" aria-live="polite">
              {total === undefined ? ' ' : countLabel(total)}
            </p>
          </div>
          <SortSelect
            value={params.sort}
            options={sortOptions}
            onChange={(sort) => onChange({ sort })}
          />
        </div>

        <ActiveFilters
          params={params}
          brands={brands}
          brandLocked={brandLocked}
          onChange={onChange}
        />
        {content}
      </div>

      <Drawer
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filters"
        side="left"
        footer={
          <Button
            variant="dark"
            className="w-full rounded-none"
            onClick={() => setFiltersOpen(false)}
          >
            {total === undefined ? 'Show results' : `Show ${countLabel(total)}`}
          </Button>
        }
      >
        {filterPanel}
      </Drawer>
    </div>
  );
}
