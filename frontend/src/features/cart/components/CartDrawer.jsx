import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate } from 'react-router';
import ErrorState from '../../../components/common/ErrorState.jsx';
import LoadingState from '../../../components/common/LoadingState.jsx';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Drawer from '../../../components/ui/Drawer.jsx';
import { formatMoney } from '../../../lib/formatMoney.js';
import { cartClosed, selectCartOpen } from '../cartSlice.js';
import { useCart } from '../useCart.js';
import CartLineItem from './CartLineItem.jsx';

const lineKey = (item) => item.id ?? `${item.slug}:${item.sku}`;

/** The bag drawer. Every figure shown comes from the API (server cart or guest pricing). */
export default function CartDrawer() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const open = useSelector(selectCartOpen);
  const bag = useCart({ priced: open });
  const close = () => dispatch(cartClosed());
  const go = (to) => {
    close();
    navigate(to);
  };

  let body;
  if (bag.isEmpty || (!bag.cart && !bag.isLoading && !bag.error)) {
    body = (
      <div className="space-y-4 py-16 text-center">
        <p className="font-display text-2xl">Your bag is empty</p>
        <p className="text-sm text-stone-600">Find something you love and it will appear here.</p>
        <Link
          to="/products"
          onClick={close}
          className="inline-block text-sm font-medium underline underline-offset-4"
        >
          Continue shopping
        </Link>
      </div>
    );
  } else if (bag.error && !bag.cart) {
    body = <ErrorState title="Couldn't load your bag" error={bag.error} onRetry={bag.refetch} />;
  } else if (!bag.cart) {
    body = <LoadingState label="Updating your bag…" />;
  } else {
    body = (
      <ul className="-my-5 divide-y divide-stone-200">
        {bag.cart.items.map((item) => (
          <CartLineItem
            key={lineKey(item)}
            item={item}
            currency={bag.cart.currency}
            onQuantity={bag.setQuantity}
            onRemove={bag.remove}
            onNavigate={close}
          />
        ))}
      </ul>
    );
  }

  const cart = bag.cart;
  const needsReview = cart && (cart.hasBlockingIssues || cart.hasPriceChanges);
  return (
    <Drawer
      open={open}
      onClose={close}
      title={`Your bag (${bag.count})`}
      footer={
        cart &&
        !bag.isEmpty && (
          <div className="space-y-4">
            <div className="flex justify-between text-sm">
              <span className="font-medium">Subtotal</span>
              <span className="font-medium">{formatMoney(cart.subtotal, cart.currency)}</span>
            </div>
            <p className="text-xs text-stone-500">Shipping is calculated at checkout.</p>
            {needsReview && (
              <Alert tone="warning">Some items need your attention. Review your bag.</Alert>
            )}
            <Button
              variant="dark"
              size="lg"
              className="w-full rounded-none"
              onClick={() => go(needsReview ? '/cart' : '/checkout')}
            >
              {needsReview ? 'Review bag' : 'Order Now'}
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="w-full rounded-none"
              onClick={() => go('/cart')}
            >
              View bag
            </Button>
          </div>
        )
      }
    >
      {body}
    </Drawer>
  );
}
