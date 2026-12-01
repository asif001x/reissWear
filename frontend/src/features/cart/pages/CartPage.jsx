import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import ConfirmDialog from '../../../components/ui/ConfirmDialog.jsx';
import Container from '../../../components/ui/Container.jsx';
import ErrorState from '../../../components/common/ErrorState.jsx';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import { formatMoney } from '../../../lib/formatMoney.js';
import CartLineItem from '../components/CartLineItem.jsx';
import { useCart } from '../useCart.js';
import StoreTitle from '../../store/StoreTitle.jsx';

const lineKey = (item) => item.id ?? `${item.slug}:${item.sku}`;

function Summary({ cart, bag }) {
  const navigate = useNavigate();
  const [reviewError, setReviewError] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const acceptChanges = async () => {
    setReviewing(true);
    setReviewError(null);
    const result = await bag.revalidate();
    setReviewing(false);
    if (!result.ok) setReviewError(result.error?.message ?? 'Please try again.');
  };
  const canCheckout = bag.isCustomer ? cart.checkoutReady : !cart.hasBlockingIssues;

  return (
    <aside aria-labelledby="summary-title" className="space-y-5 bg-canvas p-6 lg:sticky lg:top-28">
      <h2 id="summary-title" className="font-display text-xl">
        Summary
      </h2>
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between">
          <dt>
            Subtotal ({cart.itemCount} {cart.itemCount === 1 ? 'item' : 'items'})
          </dt>
          <dd>{formatMoney(cart.subtotal, cart.currency)}</dd>
        </div>
        <div className="flex justify-between text-stone-600">
          <dt>Shipping</dt>
          <dd>Calculated at checkout</dd>
        </div>
      </dl>
      {cart.hasPriceChanges && (
        <Alert tone="warning" title="Prices have changed">
          <p>Some prices changed since you added these items. Check the new prices to continue.</p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            loading={reviewing}
            onClick={acceptChanges}
          >
            Accept new prices
          </Button>
          {reviewError && <p className="mt-2 text-red-700">{reviewError}</p>}
        </Alert>
      )}
      {cart.hasBlockingIssues && (
        <Alert tone="error" title="Some items can't be ordered">
          Remove unavailable items or lower their quantity to continue.
        </Alert>
      )}
      <Button
        variant="dark"
        size="lg"
        className="w-full rounded-none"
        disabled={!canCheckout || bag.busy}
        onClick={() => navigate('/checkout')}
      >
        Order Now
      </Button>
      <p className="text-center text-xs text-stone-500">
        Totals are confirmed by the store when you check out.
      </p>
    </aside>
  );
}

/** /cart: the full cart with quantities, warnings and the way to checkout. */
export default function CartPage() {
  const bag = useCart();
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState(null);
  const cart = bag.cart;

  const clear = async () => {
    setClearing(true);
    const result = await bag.clear();
    setClearing(false);
    if (result.ok) setConfirmClear(false);
    else setClearError(result.error);
  };

  let content;
  if (bag.isEmpty || (!cart && !bag.isLoading && !bag.error && bag.sessionKnown)) {
    content = (
      <div className="space-y-4 py-16 text-center">
        <p className="font-display text-2xl">Your bag is empty</p>
        <p className="text-sm text-stone-600">Find something you love and it will appear here.</p>
        <Link
          to="/products"
          className="inline-block text-sm font-medium underline underline-offset-4"
        >
          Continue shopping
        </Link>
      </div>
    );
  } else if (bag.error && !cart) {
    content = <ErrorState title="Couldn't load your bag" error={bag.error} onRetry={bag.refetch} />;
  } else if (!cart) {
    content = (
      <div className="space-y-4" aria-label="Loading your bag" role="status">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    );
  } else {
    content = (
      <div className="grid gap-10 lg:grid-cols-[1fr_22rem]">
        <section aria-label="Items in your bag">
          <ul className="divide-y divide-stone-200 border-y border-stone-200">
            {cart.items.map((item) => (
              <CartLineItem
                key={lineKey(item)}
                item={item}
                size="lg"
                currency={cart.currency}
                onQuantity={bag.setQuantity}
                onRemove={bag.remove}
              />
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 text-sm">
            <Link to="/products" className="underline underline-offset-4">
              Continue shopping
            </Link>
            <button
              type="button"
              className="text-stone-600 underline underline-offset-4 hover:text-stone-900"
              onClick={() => setConfirmClear(true)}
            >
              Clear bag
            </button>
          </div>
        </section>
        <Summary cart={cart} bag={bag} />
      </div>
    );
  }

  return (
    <Container className="py-10 lg:py-14">
      <StoreTitle title={`Your bag`} />
      <h1 className="mb-8 font-display text-3xl sm:text-4xl">Your bag</h1>
      {content}
      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={clear}
        title="Clear your bag?"
        description="Every item will be removed from your bag."
        confirmLabel="Clear bag"
        loading={clearing}
        error={clearError}
      />
    </Container>
  );
}
