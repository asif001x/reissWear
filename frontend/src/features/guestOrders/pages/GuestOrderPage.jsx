import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import ErrorState from '../../../components/common/ErrorState.jsx';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Container from '../../../components/ui/Container.jsx';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import OrderDetails from '../../orders/components/OrderDetails.jsx';
import { useGetGuestOrderQuery } from '../../orders/ordersApi.js';
import StoreTitle from '../../store/StoreTitle.jsx';
import TrackOrderForm from '../components/TrackOrderForm.jsx';
import {
  guestOrderKey,
  guestOrderLink,
  keyFromHash,
  saveGuestOrderKey,
} from '../guestOrderKeys.js';

/** The private link, to copy or bookmark: anyone with it can see and pay for this order. */
function PrivateLink({ orderNumber, guestKey }) {
  const [copied, setCopied] = useState(false);
  const link = guestOrderLink(orderNumber, guestKey);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Alert tone="info" title="Keep this link to come back to your order">
      <p className="break-all font-mono text-xs">{link}</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" className="rounded-none" onClick={copy}>
          {copied ? 'Copied' : 'Copy link'}
        </Button>
        <span className="text-xs">
          Do not share it: it opens this order. You can also find the order with its number and your
          phone number.
        </span>
      </div>
    </Alert>
  );
}

function GuestOrder({ orderNumber, guestKey, justPlaced }) {
  const { data: order, error, refetch } = useGetGuestOrderQuery({ orderNumber, key: guestKey });
  if (error) {
    if (error.status === 404) {
      return (
        <div className="mx-auto max-w-md space-y-6">
          <Alert tone="warning" title="This order link does not work">
            It may be incomplete or out of date. Find your order with its number and your phone
            number.
          </Alert>
          <TrackOrderForm defaultOrderNumber={orderNumber} />
        </div>
      );
    }
    return <ErrorState title="We couldn't load your order" error={error} onRetry={refetch} />;
  }
  if (!order) {
    return (
      <div role="status" aria-label="Loading your order">
        <Skeleton className="h-64" />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      {justPlaced && (
        <div className="space-y-2 text-center">
          <p className="text-xs font-semibold tracking-[0.2em] text-brand-600 uppercase">
            Thank you
          </p>
          <p className="font-display text-3xl sm:text-4xl">Your order has been placed</p>
          <p className="text-sm text-stone-600">
            {order.paymentKind === 'manual'
              ? `Next: pay with ${order.paymentMethodName} and submit the transaction details below. We ship once your payment is verified.`
              : 'We will review your order and let you know when it is on its way. You pay cash on delivery.'}
          </p>
        </div>
      )}
      <PrivateLink orderNumber={order.orderNumber} guestKey={guestKey} />
      <OrderDetails order={order} guestKey={guestKey} />
      <Link to="/products" className="inline-block text-sm underline underline-offset-4">
        Continue shopping
      </Link>
    </div>
  );
}

/**
 * /orders/track/:orderNumber: a guest order (no account). The key comes from the private link
 * (`#key=...`, saved in this browser and removed from the address bar) or from this browser's
 * saved keys; without one the guest finds the order with its number and phone.
 */
export default function GuestOrderPage() {
  const { orderNumber: raw } = useParams();
  const orderNumber = String(raw ?? '').toUpperCase();
  const location = useLocation();
  const navigate = useNavigate();
  const fromLink = keyFromHash(location.hash);
  const guestKey = fromLink ?? guestOrderKey(orderNumber);

  useEffect(() => {
    if (!fromLink) return;
    saveGuestOrderKey(orderNumber, fromLink);
    // Keep the key out of the address bar (it stays in this browser's storage).
    navigate(
      { pathname: location.pathname, search: location.search, hash: '' },
      { replace: true, state: location.state },
    );
  }, [fromLink, orderNumber, navigate, location.pathname, location.search, location.state]);

  return (
    <Container className="py-10 lg:py-14">
      <StoreTitle title={`Order ${orderNumber}`} />
      {guestKey ? (
        <GuestOrder
          orderNumber={orderNumber}
          guestKey={guestKey}
          justPlaced={Boolean(location.state?.placed)}
        />
      ) : (
        <div className="mx-auto max-w-md space-y-6">
          <h1 className="font-display text-3xl">Find your order</h1>
          <TrackOrderForm defaultOrderNumber={orderNumber} />
        </div>
      )}
    </Container>
  );
}
