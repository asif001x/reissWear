import { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import { Link, useParams } from 'react-router';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import ErrorState from '../../../components/common/ErrorState.jsx';
import ProtectedRoute from '../../../components/common/ProtectedRoute.jsx';
import Container from '../../../components/ui/Container.jsx';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import { AddressLines } from '../../account/components/AddressCard.jsx';
import { cartApi } from '../../cart/cartApi.js';
import {
  OrderItemsList,
  OrderStatusBadge,
  TotalsList,
} from '../../orders/components/OrderSummaryParts.jsx';
import { useGetMyOrderQuery } from '../../orders/ordersApi.js';
import { deliveryEstimate } from '../../orders/orderLabels.js';
import PaymentPanel from '../../payments/components/PaymentPanel.jsx';
import StoreTitle from '../../store/StoreTitle.jsx';

function Confirmation() {
  const { orderNumber } = useParams();
  const dispatch = useDispatch();
  const { data: order, error, refetch } = useGetMyOrderQuery(orderNumber);

  // The order emptied the server cart: reload it now that checkout is gone (header count).
  useEffect(() => {
    dispatch(cartApi.util.invalidateTags(['Cart']));
  }, [dispatch]);

  if (error) {
    return (
      <ErrorState
        title={error.status === 404 ? 'Order not found' : "We couldn't load your order"}
        error={error}
        onRetry={error.status === 404 ? undefined : refetch}
      />
    );
  }
  if (!order) {
    return (
      <div role="status" aria-label="Loading your order">
        <Skeleton className="h-64" />
      </div>
    );
  }
  const estimate = deliveryEstimate(order.shippingMethod);
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-3 text-center">
        <p className="text-xs font-semibold tracking-[0.2em] text-brand-600 uppercase">Thank you</p>
        <h1 className="font-display text-3xl sm:text-4xl">Your order has been placed</h1>
        <p className="text-stone-600">
          Order number <strong className="text-stone-900">{order.orderNumber}</strong>
        </p>
        <OrderStatusBadge status={order.status} />
        <p className="text-sm text-stone-600">
          {order.paymentKind === 'manual'
            ? `Next: pay with ${order.paymentMethodName} and submit the transaction details below. We ship once your payment is verified.`
            : 'We will review your order and let you know when it is on its way. You pay cash on delivery.'}
        </p>
      </div>
      <PaymentPanel order={order} />
      <div className="grid gap-8 sm:grid-cols-2">
        <section aria-labelledby="ship-title" className="space-y-2">
          <h2 id="ship-title" className="font-medium">
            Delivery
          </h2>
          <AddressLines address={order.shippingAddress} />
          <p className="text-sm text-stone-600">
            {order.shippingMethod.name}
            {estimate && ` · ${estimate}`}
          </p>
        </section>
        <section aria-labelledby="total-title" className="space-y-2">
          <h2 id="total-title" className="font-medium">
            Total
          </h2>
          <TotalsList totals={order.totals} />
        </section>
      </div>
      <section aria-labelledby="items-title">
        <h2 id="items-title" className="font-medium">
          Items ({order.itemCount})
        </h2>
        <OrderItemsList items={order.items} currency={order.totals.currency} />
      </section>
      <div className="flex flex-wrap justify-center gap-6 text-sm">
        <Link
          to={`/account/orders/${order.orderNumber}`}
          className="font-medium underline underline-offset-4"
        >
          View order details
        </Link>
        <Link to="/products" className="underline underline-offset-4">
          Continue shopping
        </Link>
      </div>
    </div>
  );
}

/** /checkout/complete/:orderNumber, shown once the API confirmed the order. */
export default function OrderConfirmationPage() {
  return (
    <Container className="py-10 lg:py-14">
      <StoreTitle title={`Order placed`} />
      <ProtectedRoute redirectTo="/login" accountType={ACCOUNT_TYPES.CUSTOMER}>
        <Confirmation />
      </ProtectedRoute>
    </Container>
  );
}
