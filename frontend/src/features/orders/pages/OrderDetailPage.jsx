import { Link, useParams } from 'react-router';
import ErrorState from '../../../components/common/ErrorState.jsx';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import OrderDetails from '../components/OrderDetails.jsx';
import { useGetMyOrderQuery } from '../ordersApi.js';
import StoreTitle from '../../store/StoreTitle.jsx';

/** /account/orders/:orderNumber: the customer's own order, from its snapshot. */
export default function OrderDetailPage() {
  const { orderNumber } = useParams();
  const { data: order, error, refetch } = useGetMyOrderQuery(orderNumber);

  if (error) {
    return (
      <div className="space-y-4">
        <ErrorState
          title={error.status === 404 ? 'Order not found' : "We couldn't load this order"}
          error={error}
          onRetry={error.status === 404 ? undefined : refetch}
        />
        <Link to="/account/orders" className="text-sm underline underline-offset-4">
          Back to your orders
        </Link>
      </div>
    );
  }
  if (!order) {
    return (
      <div role="status" aria-label="Loading the order">
        <Skeleton className="h-64" />
      </div>
    );
  }
  return (
    <>
      <StoreTitle title={`Order ${order.orderNumber}`} />
      <OrderDetails order={order} back={{ to: '/account/orders', label: 'Your orders' }} />
    </>
  );
}
