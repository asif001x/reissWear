import { useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import ErrorState from '../../../components/common/ErrorState.jsx';
import Alert from '../../../components/ui/Alert.jsx';
import Container from '../../../components/ui/Container.jsx';
import Breadcrumbs from '../../../components/ui/Breadcrumbs.jsx';
import Button from '../../../components/ui/Button.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import QuantitySelector from '../../../components/ui/QuantitySelector.jsx';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import { cn } from '../../../lib/cn.js';
import { useCart } from '../../cart/useCart.js';
import { useGetProductQuery, useGetRelatedProductsQuery } from '../catalogApi.js';
import { discountPercent } from '../discount.js';
import Price from '../components/Price.jsx';
import ProductGallery from '../components/ProductGallery.jsx';
import RichText from '../components/RichText.jsx';
import ProductRail from '../components/ProductRail.jsx';
import { findVariant, initialSelection, selectValue, valueStates } from '../variantSelection.js';
import StoreTitle from '../../store/StoreTitle.jsx';
import { useStoreIdentity } from '../../store/storeIdentity.js';

function Availability({ variant }) {
  if (!variant) {
    return <p className="text-base text-stone-600">Choose the options above.</p>;
  }
  if (variant.availability === 'out_of_stock') {
    return <p className="text-base font-medium text-stone-500">Sold out</p>;
  }
  const low = variant.availability === 'low_stock';
  return (
    <p className="flex items-center gap-2 text-base text-stone-700">
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${low ? 'bg-amber-500' : 'bg-brand-500'}`}
      />
      {low ? `Only ${variant.stockLeft} left in stock` : 'In stock, ready to ship'}
    </p>
  );
}

/**
 * Description and Shipping & Returns as tabs under the product (full width). The description
 * is the API's plain text, shown with paragraphs, lists and bold (RichText; never HTML).
 */
function ProductTabs({ product }) {
  // Shipping & returns text is edited in /admin/settings (store identity).
  const store = useStoreIdentity();
  const tabs = [
    product.description && {
      id: 'description',
      label: 'Description',
      body: <RichText text={product.description} />,
    },
    store.shippingLines.length > 0 && {
      id: 'shipping',
      label: store.shippingTitle || 'Shipping & Returns',
      body: (
        <ul className="list-[circle] space-y-3 pl-6 marker:text-stone-500">
          {store.shippingLines.map((line, index) => (
            <li key={index} className="pl-1">
              {line}
            </li>
          ))}
        </ul>
      ),
    },
  ].filter(Boolean);
  const [active, setActive] = useState(tabs[0].id);
  const current = tabs.find((t) => t.id === active) ?? tabs[0];
  const tabRefs = useRef({});
  // Left/right arrows move between tabs (the WAI-ARIA tabs pattern).
  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = tabs.findIndex((t) => t.id === current.id);
    const next = tabs[(i + step + tabs.length) % tabs.length];
    setActive(next.id);
    tabRefs.current[next.id]?.focus();
  };

  return (
    <section className="border border-stone-200 bg-white">
      <div
        role="tablist"
        aria-label="Product information"
        className="flex gap-2 overflow-x-auto border-b border-stone-200 px-4 sm:px-8"
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab) => {
          const selected = tab.id === current.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(tab.id)}
              className={cn(
                '-mb-px border-b-2 px-3 py-4 text-base font-semibold tracking-[0.12em] whitespace-nowrap uppercase transition-colors sm:px-4',
                selected
                  ? 'border-brand-600 text-brand-600'
                  : 'border-transparent text-stone-500 hover:text-stone-900',
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={`panel-${current.id}`}
        aria-labelledby={`tab-${current.id}`}
        tabIndex={0}
        className="px-4 py-6 text-lg leading-relaxed text-stone-700 sm:px-8 sm:py-8"
      >
        {current.body}
      </div>
    </section>
  );
}

function DetailsSkeleton() {
  return (
    <div role="status" className="grid gap-10 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-16">
      <span className="sr-only">Loading product…</span>
      <Skeleton className="mx-auto h-[400px] w-[350px] max-w-full lg:mx-0" />
      <div className="space-y-4">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-10 w-3/4" />
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </div>
  );
}

/**
 * One option (e.g. Size) as a radio group. A value that does not exist together with the
 * other chosen values is shown as such but stays choosable: choosing it switches the other
 * options to a real variant that has it. A value no variant has is disabled.
 */
function OptionPicker({ product, selection, option, onSelect }) {
  const states = valueStates(product, selection, option.name);
  return (
    <fieldset className="space-y-2">
      <legend className="text-base font-medium text-stone-900">
        {option.name}
        {selection[option.name] && (
          <span className="font-normal text-stone-600">: {selection[option.name]}</span>
        )}
      </legend>
      <div className="flex flex-wrap gap-2">
        {states.map(({ value, exists, inStock }) => {
          const checked = selection[option.name] === value;
          const offered = product.variants.some((v) => v.optionValues[option.name] === value);
          return (
            <label
              key={value}
              className={cn(
                'relative inline-flex min-w-12 cursor-pointer items-center justify-center border px-3 py-2 text-base has-focus-visible:ring-2 has-focus-visible:ring-stone-900',
                checked
                  ? 'border-stone-900 bg-stone-900 text-white'
                  : 'border-stone-300 text-stone-900 hover:border-stone-900',
                !exists && 'border-dashed text-stone-500',
                !offered && 'cursor-not-allowed text-stone-300 hover:border-stone-300',
                exists && !inStock && !checked && 'text-stone-500 line-through',
              )}
            >
              <input
                type="radio"
                name={`option-${option.name}`}
                value={value}
                checked={checked}
                disabled={!offered}
                aria-label={`${value}${
                  exists && !inStock
                    ? ' (sold out)'
                    : offered && !exists
                      ? ' (changes the other options)'
                      : ''
                }`}
                onChange={() => onSelect(option.name, value)}
                className="sr-only"
              />
              {value}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * Add to Cart (stays on the page and says so) and Order Now (adds, then goes to checkout).
 * Both go through the one cart interface: the server cart for customers, the browser bag for
 * everyone else. A variant already in the cart gets its quantity raised (never a second line);
 * stock and limits are checked there and again by checkout, which prices the order.
 */
function PurchasePanel({ product, variant }) {
  const navigate = useNavigate();
  const { add } = useCart({ priced: false });
  const [quantity, setQuantity] = useState(1);
  const [pending, setPending] = useState(null); // 'cart' | 'order' while adding
  const [error, setError] = useState(null);
  const [added, setAdded] = useState(null); // the quantity just added (success message)

  if (!variant || variant.maxQuantity < 1) {
    return (
      <Button variant="secondary" size="lg" disabled className="w-full rounded-none">
        {variant ? 'Sold out' : 'Choose options'}
      </Button>
    );
  }
  const qty = Math.min(quantity, variant.maxQuantity);
  const options = Object.values(variant.optionValues ?? {}).join(' / ');
  const addToCart = async (intent) => {
    setPending(intent);
    setError(null);
    setAdded(null);
    const result = await add(
      { slug: product.slug, sku: variant.sku, maxQuantity: variant.maxQuantity },
      qty,
    );
    setPending(null);
    if (!result.ok) {
      setError(result.error?.message ?? 'Could not add this item. Please try again.');
    } else if (intent === 'order') {
      navigate('/checkout');
    } else {
      setAdded(qty);
    }
  };
  return (
    <div className="space-y-4">
      <QuantitySelector
        value={qty}
        onChange={(n) => {
          setQuantity(n);
          setAdded(null);
        }}
        max={variant.maxQuantity}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Button
          variant="outline"
          size="lg"
          className="w-full rounded-none"
          loading={pending === 'cart'}
          disabled={pending !== null}
          onClick={() => addToCart('cart')}
        >
          <Icon name="bag" className="size-5" />
          Add to Cart
        </Button>
        <Button
          variant="primary"
          size="lg"
          className="w-full rounded-none"
          loading={pending === 'order'}
          disabled={pending !== null}
          onClick={() => addToCart('order')}
        >
          Order Now
        </Button>
      </div>
      {added !== null && (
        <Alert tone="success" title="Added to your cart">
          {added} × {product.name}
          {options && ` (${options})`}.{' '}
          <Link to="/cart" className="font-medium underline underline-offset-4">
            View cart
          </Link>
        </Alert>
      )}
      {error && (
        <Alert tone="error" title="Not added to your cart">
          {error}
        </Alert>
      )}
    </div>
  );
}

function ProductView({ product }) {
  const [params, setParams] = useSearchParams();
  const [selection, setSelection] = useState(() => initialSelection(product, params.get('sku')));
  const variant = findVariant(product, selection);
  const discount = variant ? discountPercent(variant.price, variant.compareAtPrice) : 0;

  const choose = (name, value) => {
    const next = selectValue(product, selection, name, value);
    setSelection(next);
    const chosen = findVariant(product, next);
    // The choice is shareable (?sku=); invalid SKUs in the URL are simply ignored.
    if (chosen) setParams({ sku: chosen.sku }, { replace: true, preventScrollReset: true });
  };

  return (
    <div className="space-y-14">
      <div className="grid gap-10 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-16">
        <ProductGallery
          images={product.images}
          productName={product.name}
          focusUrl={variant?.image?.url}
        />

        <div className="lg:sticky lg:top-28 lg:self-start">
          <div className="space-y-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-sm font-semibold tracking-[0.2em] uppercase">
                <Link to={`/c/${product.category.slug}`} className="text-brand-600 hover:underline">
                  {product.category.name}
                </Link>
                {product.brand && (
                  <Link
                    to={`/brands/${product.brand.slug}`}
                    className="text-stone-500 hover:underline"
                  >
                    {product.brand.name}
                  </Link>
                )}
              </div>
              <h1 className="font-display text-3xl leading-tight text-stone-900 sm:text-4xl">
                {product.name}
              </h1>
              <div className="flex items-center gap-3">
                {variant ? (
                  <Price price={variant.price} compareAtPrice={variant.compareAtPrice} size="lg" />
                ) : (
                  <Price price={product.price} maxPrice={product.maxPrice} size="lg" />
                )}
                {discount > 0 && (
                  <span className="text-sm font-semibold text-clay-600">Save {discount}%</span>
                )}
              </div>
              <Availability variant={variant} />
              {variant && <p className="text-sm text-stone-500">SKU: {variant.sku}</p>}
            </div>

            {product.shortDescription && (
              <p className="text-lg leading-relaxed text-stone-700">{product.shortDescription}</p>
            )}

            {product.options.map((option) => (
              <OptionPicker
                key={option.name}
                product={product}
                selection={selection}
                option={option}
                onSelect={choose}
              />
            ))}

            <PurchasePanel key={variant?.sku ?? 'none'} product={product} variant={variant} />
          </div>
        </div>
      </div>
      <ProductTabs product={product} />
    </div>
  );
}

/** /products/:slug[?sku=] */
export default function ProductDetailsPage() {
  const { slug } = useParams();
  const { data: product, error, isLoading, refetch } = useGetProductQuery(slug);
  const related = useGetRelatedProductsQuery(slug, { skip: !product });

  if (isLoading) {
    return (
      <Container className="py-10 lg:py-14">
        <DetailsSkeleton />
      </Container>
    );
  }
  if (error?.status === 404 || error?.status === 400) {
    return (
      <Container className="max-w-xl space-y-4 py-24 text-center">
        <StoreTitle title={`Product not found`} />
        <h1 className="font-display text-3xl">Product not found</h1>
        <p className="text-stone-600">This product doesn&apos;t exist or is no longer available.</p>
        <Link
          to="/products"
          className="inline-block text-sm font-medium underline underline-offset-4"
        >
          Continue shopping
        </Link>
      </Container>
    );
  }
  if (error) {
    return (
      <Container className="py-10">
        <ErrorState title="Couldn't load this product" error={error} onRetry={refetch} />
      </Container>
    );
  }

  return (
    <Container className="space-y-24 py-10 lg:py-14">
      <StoreTitle title={`${product.seo.title}`} />
      {product.seo.description && <meta name="description" content={product.seo.description} />}
      <div className="space-y-6">
        <Breadcrumbs
          items={[
            { label: 'Home', to: '/' },
            ...product.category.ancestors.map((a) => ({ label: a.name, to: `/c/${a.slug}` })),
            { label: product.category.name, to: `/c/${product.category.slug}` },
            { label: product.name },
          ]}
        />
        {/* Keyed by slug so the selection and gallery reset when opening another product. */}
        <ProductView key={product.slug} product={product} />
      </div>

      <ProductRail
        title="You may also like"
        eyebrow={`More in ${product.category.name}`}
        viewAll={{ label: `Shop ${product.category.name}`, to: `/c/${product.category.slug}` }}
        products={related.data}
        isLoading={related.isLoading}
        error={related.error}
        onRetry={related.refetch}
      />
    </Container>
  );
}
