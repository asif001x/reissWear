import { Link } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Icon from '../../../components/ui/Icon.jsx';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { formatMoney } from '../../../lib/formatMoney.js';
import { cn } from '../../../lib/cn.js';
import { useGetSalesAnalyticsQuery } from '../api/analyticsApi.js';
import { useListAdminOrdersQuery } from '../api/ordersApi.js';
import { useListAdminProductsQuery } from '../api/productsApi.js';
import { PERIOD_UNITS, RECENT_ORDERS_ARGS, periodRange } from './periods.js';
import { changeOf } from './chartScale.js';
import Sparkline from './Sparkline.jsx';
import { CARD_LIFT, CARD_SURFACE, ICON_TONES, LINE_COLORS } from './surface.js';

const count = new Intl.NumberFormat('en');
const percent = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

function TrendChip({ change, unit }) {
  if (change === null) return null;
  const up = change >= 0;
  return (
    <p className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
      <span
        className={cn(
          'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-semibold ring-1 ring-inset',
          up
            ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
            : 'bg-red-50 text-red-700 ring-red-200',
        )}
      >
        <span aria-hidden="true">{up ? '↑' : '↓'}</span>
        <span className="sr-only">{up ? 'Up' : 'Down'}</span>
        {percent.format(Math.abs(change))}%
      </span>
      this {unit} vs the previous one
    </p>
  );
}

function SummaryCard({ label, icon, tone, to, result, value, hint, series, unit }) {
  const { data, isLoading, isError } = result;
  return (
    <li>
      <Link to={to} className={cn('block h-full p-5', CARD_SURFACE, CARD_LIFT)}>
        <div className="flex items-start justify-between gap-3">
          <span
            className={cn(
              'flex size-11 shrink-0 items-center justify-center rounded-full text-white shadow-lg ring-4',
              ICON_TONES[tone],
            )}
          >
            <Icon name={icon} />
          </span>
          {!isLoading && !isError && <Sparkline values={series} color={LINE_COLORS[tone]} />}
        </div>
        <p className="mt-4 text-sm font-medium text-slate-500">{label}</p>
        <div className="min-h-14">
          {isLoading ? (
            <>
              <span className="sr-only">Loading</span>
              <Skeleton className="mt-1 h-8 w-28 rounded bg-slate-200/70" />
              <Skeleton className="mt-2 h-4 w-36 rounded bg-slate-200/70" />
            </>
          ) : isError ? (
            <p className="pt-1 text-sm text-slate-500">Unavailable right now.</p>
          ) : (
            <>
              <p className="truncate text-2xl font-bold tracking-tight text-slate-900 tabular-nums sm:text-3xl">
                {value(data)}
              </p>
              <p className="mt-1 truncate text-sm text-slate-500">{hint(data)}</p>
              {series && <TrendChip change={changeOf(series)} unit={unit} />}
            </>
          )}
        </div>
      </Link>
    </li>
  );
}

const total = (data) => count.format(data.pagination?.total ?? 0);

function RevenueCard({ period }) {
  const result = useGetSalesAnalyticsQuery(period);
  return (
    <SummaryCard
      label="Total revenue"
      icon="card"
      tone="violet"
      to="/admin/orders?paymentStatus=paid"
      result={result}
      value={(d) => formatMoney(d.allTime.revenue)}
      hint={(d) => `${formatMoney(d.totals.revenue)} in the ${periodRange(period)}`}
      series={result.data?.buckets.map((b) => b.revenue)}
      unit={PERIOD_UNITS[period]}
    />
  );
}

/** The orders trend comes from analytics, so it is only drawn for staff who may read it. */
function OrdersCard({ period, withTrend }) {
  const result = useListAdminOrdersQuery(RECENT_ORDERS_ARGS);
  const sales = useGetSalesAnalyticsQuery(period, { skip: !withTrend });
  return (
    <SummaryCard
      label="Total orders"
      icon="bag"
      tone="sky"
      to="/admin/orders"
      result={result}
      value={total}
      hint={() => 'All time, every status'}
      series={withTrend ? sales.data?.buckets.map((b) => b.orders) : undefined}
      unit={PERIOD_UNITS[period]}
    />
  );
}

function PendingOrdersCard() {
  const result = useListAdminOrdersQuery({ status: 'pending', limit: 1 });
  return (
    <SummaryCard
      label="Pending orders"
      icon="list"
      tone="amber"
      to="/admin/orders?status=pending"
      result={result}
      value={total}
      hint={() => 'Waiting to be confirmed'}
    />
  );
}

function ProductsCard() {
  const result = useListAdminProductsQuery({ limit: 1 });
  const active = useListAdminProductsQuery({ status: 'active', limit: 1 });
  return (
    <SummaryCard
      label="Total products"
      icon="box"
      tone="emerald"
      to="/admin/products"
      result={result}
      value={total}
      hint={() =>
        active.data ? `${total(active.data)} published` : 'Drafts, published and archived'
      }
    />
  );
}

/** The four headline numbers. Each card needs its own permission and is hidden without it. */
export default function SummaryCards({ period }) {
  const { can } = usePermissions();
  const analytics = can(PERMISSIONS.ANALYTICS_READ);
  const cards = [
    analytics && <RevenueCard key="revenue" period={period} />,
    can(PERMISSIONS.ORDER_READ) && (
      <OrdersCard key="orders" period={period} withTrend={analytics} />
    ),
    can(PERMISSIONS.ORDER_READ) && <PendingOrdersCard key="pending" />,
    can(PERMISSIONS.PRODUCT_READ) && <ProductsCard key="products" />,
  ].filter(Boolean);
  if (!cards.length) return null;
  return (
    <ul aria-label="Summary" className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
      {cards}
    </ul>
  );
}
