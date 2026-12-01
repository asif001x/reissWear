import { useId } from 'react';
import { Link } from 'react-router';
import { cn } from '../../../lib/cn.js';
import { PRICE_RANGES } from '../catalogParams.js';

const groupTitle = 'mb-3 text-xs font-semibold tracking-[0.18em] text-stone-900 uppercase';

const rangeId = (minPrice, maxPrice) =>
  PRICE_RANGES.find((r) => r.min === minPrice && r.max === maxPrice)?.id ?? 'any';

/**
 * Listing filters: category (links; the tree flattened with its levels), brand, price range,
 * availability. Category options are links built by `categoryHref(slug | null)`; the other
 * filters report changes through `onChange(changes)`. `brands` is omitted on a brand's page.
 */
export default function FilterPanel({ categories, brands, params, categoryHref, onChange }) {
  // Unique per instance: the desktop sidebar and the mobile drawer can both be mounted.
  const uid = useId();
  const selectedRange = rangeId(params.minPrice, params.maxPrice);

  const selectRange = (id) => {
    const range = PRICE_RANGES.find((r) => r.id === id);
    onChange({ minPrice: range?.min, maxPrice: range?.max });
  };

  return (
    <div className="space-y-8">
      <section aria-labelledby={`${uid}-category`}>
        <h3 id={`${uid}-category`} className={groupTitle}>
          Category
        </h3>
        <ul className="space-y-2 text-sm">
          {[{ slug: null, name: 'All products', level: 0 }, ...categories].map((category) => {
            const active = (params.category ?? null) === category.slug;
            return (
              <li
                key={category.slug ?? 'all'}
                style={{ paddingLeft: `${category.level * 0.875}rem` }}
              >
                <Link
                  to={categoryHref(category.slug)}
                  aria-current={active ? 'true' : undefined}
                  className={cn(
                    'hover:text-stone-900',
                    active
                      ? 'font-medium text-stone-900 underline underline-offset-4'
                      : 'text-stone-600',
                  )}
                >
                  {category.name}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {brands?.length > 0 && (
        <fieldset>
          <legend className={groupTitle}>Brand</legend>
          <div className="space-y-2 text-sm">
            {[{ slug: '', name: 'All brands' }, ...brands].map((brand) => (
              <label
                key={brand.slug || 'all'}
                className="flex cursor-pointer items-center gap-3 text-stone-700"
              >
                <input
                  type="radio"
                  name={`${uid}-brand`}
                  value={brand.slug}
                  checked={(params.brand ?? '') === brand.slug}
                  onChange={() => onChange({ brand: brand.slug || undefined })}
                  className="size-4 accent-stone-900"
                />
                {brand.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset>
        <legend className={groupTitle}>Price</legend>
        <div className="space-y-2 text-sm">
          {[{ id: 'any', label: 'Any price' }, ...PRICE_RANGES].map((range) => (
            <label key={range.id} className="flex cursor-pointer items-center gap-3 text-stone-700">
              <input
                type="radio"
                name={`${uid}-price`}
                value={range.id}
                checked={selectedRange === range.id}
                onChange={() => selectRange(range.id)}
                className="size-4 accent-stone-900"
              />
              {range.label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={groupTitle}>Availability</legend>
        <label className="flex cursor-pointer items-center gap-3 text-sm text-stone-700">
          <input
            type="checkbox"
            checked={Boolean(params.inStock)}
            onChange={(event) => onChange({ inStock: event.target.checked || undefined })}
            className="size-4 accent-stone-900"
          />
          In stock only
        </label>
        <label className="mt-3 flex cursor-pointer items-center gap-3 text-sm text-stone-700">
          <input
            type="checkbox"
            checked={Boolean(params.onSale)}
            onChange={(event) => onChange({ onSale: event.target.checked || undefined })}
            className="size-4 accent-stone-900"
          />
          On sale
        </label>
      </fieldset>
    </div>
  );
}
