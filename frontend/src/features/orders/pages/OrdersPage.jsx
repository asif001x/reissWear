import { Link, useSearchParams } from 'react-router';
import ErrorState from '../../../components/common/ErrorState.jsx';
import Pagination from '../../../components/ui/Pagination.jsx';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import { formatMoney } from '../../../lib/formatMoney.js';
import { OrderStatusBadge } from '../components/OrderSummaryParts.jsx';
import { CUSTOMER_PAYMENT_BADGES, formatOrderDate } from '../orderLabels.js';
import { useGetMyOrdersQuery } from '../ordersApi.js';
import StoreTitle from '../../store/StoreTitle.jsx';
import ShopImage from '../../../components/ui/ShopImage.jsx';

const PAGE_SIZE = 10;

/** /account/orders: the customer's order history, newest first; the page is in the URL. */
export default function OrdersPage() {
  const [params] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const { data, error, isLoading, refetch } = useGetMyOrdersQuery({ page, limit: PAGE_SIZE });

  let content;
  if (error) {
    content = <ErrorState title="We couldn't load your orders" error={error} onRetry={refetch} />;
  } else if (isLoading || !data) {
    content = (
      <div role="status" aria-label="Loading your orders" className="space-y-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    );
  } else if (data.items.length === 0) {
    content = (
      <div className="space-y-3 border border-stone-200 p-8 text-center">
        <p className="font-medium">No orders yet</p>
        <p className="text-sm text-stone-600">When you place an order it will appear here.</p>
        <Link to="/products" className="inline-block text-sm underline underline-offset-4">
          Start shopping
        </Link>
      </div>
    );
  } else {
    content = (
      <>
        <ul className="divide-y divide-stone-200 border-y border-stone-200">
          {data.items.map((order) => (
            <li key={order.orderNumber}>
              <Link
                to={`/account/orders/${order.orderNumber}`}
                className="flex flex-wrap items-center gap-4 py-5 hover:bg-canvas sm:flex-nowrap"
              >
                <div className="flex -space-x-3">
                  {order.preview.map((p, index) =>
                    p.image ? (
                      <ShopImage
                        key={index}
                        src={p.image.url}
                        sizes="56px"
                        maxWidth={256}
                        alt=""
                        className="size-14 border-2 border-white bg-canvas object-cover"
                      />
                    ) : (
                      <span key={index} className="size-14 border-2 border-white bg-canvas" />
                    ),
                  )}
                </div>
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium text-stone-900">{order.orderNumber}</p>
                  <p className="text-stone-600">
                    {formatOrderDate(order.placedAt)} · {order.itemCount}{' '}
                    {order.itemCount === 1 ? 'item' : 'items'}
                  </p>
                  {order.paymentKind === 'manual' && order.status !== 'cancelled' && (
                    <p className="text-stone-700">
                      {order.paymentMethodName}: {CUSTOMER_PAYMENT_BADGES[order.paymentStatus]}
                    </p>
                  )}
                </div>
                <OrderStatusBadge status={order.status} />
                <p className="w-24 text-right text-sm font-medium">
                  {formatMoney(order.grandTotal, order.currency)}
                </p>
              </Link>
            </li>
          ))}
        </ul>
        {data.pagination && (
          <div className="mt-6">
            <Pagination
              page={data.pagination.page}
              totalPages={data.pagination.totalPages}
              hrefFor={(p) => `/account/orders?page=${p}`}
            />
          </div>
        )}
      </>
    );
  }

  return (
    <div className="space-y-6">
      <StoreTitle title={`Your orders`} />
      <h1 className="font-display text-2xl">Orders</h1>
      {content}
    </div>
  );
}
