import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import Badge from '../../../components/ui/Badge.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import Spinner from '../../../components/ui/Spinner.jsx';
import { cn } from '../../../lib/cn.js';
import { useAddToBag } from '../../cart/useAddToBag.js';
import { useCart } from '../../cart/useCart.js';
import { discountPercent } from '../discount.js';
import Price from './Price.jsx';
import ShopImage from '../../../components/ui/ShopImage.jsx';

const action =
  'inline-flex h-9 min-w-0 items-center justify-center gap-1.5 px-2 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-stone-900 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm';
const addStyle = cn(
  action,
  'border border-stone-900 text-stone-900 hover:bg-stone-900 hover:text-white',
);
const orderStyle = cn(action, 'bg-brand-600 text-white hover:bg-brand-700');

/**
 * Add to Cart and Order Now under the card. With nothing to choose (`quickAdd`: one variant in
 * stock) they act right away: Add to Cart opens the drawer, Order Now adds and goes to
 * checkout. A product with options opens its page to choose them first.
 */
function CardActions({ product, href }) {
  const addToBag = useAddToBag();
  const { add } = useCart({ priced: false });
  const navigate = useNavigate();
  const [pending, setPending] = useState(null); // 'cart' | 'order'
  const [error, setError] = useState(null);

  if (!product.inStock) {
    return (
      <button
        type="button"
        disabled
        className={cn(action, 'w-full border border-stone-200 text-stone-400')}
      >
        Sold out
      </button>
    );
  }
  if (!product.quickAdd) {
    return (
      <div className="grid grid-cols-2 gap-2">
        <Link to={href} aria-label={`Choose options for ${product.name}`} className={addStyle}>
          Add to Cart
        </Link>
        <Link
          to={href}
          aria-label={`Choose options to order ${product.name}`}
          className={orderStyle}
        >
          Order Now
        </Link>
      </div>
    );
  }

  const item = { slug: product.slug, ...product.quickAdd };
  const run = async (intent) => {
    setPending(intent);
    setError(null);
    const result = intent === 'order' ? await add(item, 1) : await addToBag(item, 1);
    setPending(null);
    if (!result.ok) setError(result.error?.message ?? 'Could not add this item.');
    else if (intent === 'order') navigate('/checkout');
  };
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => run('cart')}
          disabled={pending !== null}
          aria-label={`Add ${product.name} to cart`}
          className={addStyle}
        >
          {pending === 'cart' ? (
            <Spinner size="sm" />
          ) : (
            <Icon name="bag" className="size-4 shrink-0" />
          )}
          Add to Cart
        </button>
        <button
          type="button"
          onClick={() => run('order')}
          disabled={pending !== null}
          aria-label={`Order ${product.name} now`}
          className={orderStyle}
        >
          {pending === 'order' && <Spinner size="sm" />}
          Order Now
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Product tile (public product summary) with a fixed 4:5 image; on hover-capable devices the
 * second image fades in. Add to Cart and Order Now sit under the price (CardActions).
 */
export default function ProductCard({ product }) {
  const href = `/products/${product.slug}`;
  const soldOut = !product.inStock;
  const discount = discountPercent(product.price, product.compareAtPrice);

  return (
    <article className="group relative flex flex-col">
      <div className="relative aspect-[8/9] overflow-hidden bg-canvas">
        <Link to={href} tabIndex={-1} aria-hidden="true">
          {product.image && (
            <ShopImage
              src={product.image.url}
              sizes="(min-width: 1024px) 25vw, 50vw"
              maxWidth={828}
              alt=""
              loading="lazy"
              decoding="async"
              className="absolute inset-0 size-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
            />
          )}
          {product.hoverImage && (
            <ShopImage
              src={product.hoverImage.url}
              sizes="(min-width: 1024px) 25vw, 50vw"
              maxWidth={828}
              alt=""
              loading="lazy"
              decoding="async"
              className="absolute inset-0 size-full object-cover opacity-0 transition-opacity duration-500 pointer-fine:group-hover:opacity-100"
            />
          )}
        </Link>

        <div className="pointer-events-none absolute top-3 left-3 flex flex-col items-start gap-1">
          {soldOut && <Badge tone="muted">Sold out</Badge>}
          {!soldOut && discount > 0 && <Badge tone="sale">−{discount}%</Badge>}
        </div>
      </div>

      <div className="mt-3 space-y-1">
        {product.brand && <p className="text-sm text-stone-500">{product.brand.name}</p>}
        <h3 className="text-lg leading-snug text-stone-900">
          <Link to={href} className="hover:underline hover:underline-offset-4">
            {product.name}
          </Link>
        </h3>
        <Price
          price={product.price}
          maxPrice={product.maxPrice}
          compareAtPrice={product.compareAtPrice}
        />
      </div>
      <div className="mt-3">
        <CardActions product={product} href={href} />
      </div>
    </article>
  );
}
