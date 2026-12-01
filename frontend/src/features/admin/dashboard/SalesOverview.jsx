import { useId, useState } from 'react';
import { formatMoney, formatMoneyCompact } from '../../../lib/formatMoney.js';
import { cn } from '../../../lib/cn.js';
import { useGetSalesAnalyticsQuery } from '../api/analyticsApi.js';
import AreaChart from './AreaChart.jsx';
import { bucketTitle } from './chartScale.js';
import { Widget, WidgetError, WidgetLoading } from './DashboardWidget.jsx';
import { PERIOD_OPTIONS, periodRange } from './periods.js';

const count = new Intl.NumberFormat('en');
const plural = (n, word) => `${count.format(n)} ${word}${n === 1 ? '' : 's'}`;

const METRICS = [
  {
    value: 'revenue',
    label: 'Revenue',
    format: formatMoney,
    axis: formatMoneyCompact,
    detail: (b) => plural(b.paidOrders, 'paid order'),
  },
  {
    value: 'sales',
    label: 'Sales',
    format: formatMoney,
    axis: formatMoneyCompact,
    detail: (b) => plural(b.orders, 'order'),
  },
  {
    value: 'orders',
    label: 'Orders',
    format: (n) => count.format(n),
    axis: (n) => count.format(Math.round(n)),
  },
];

/** Segmented control (one choice, shown as pressed buttons). */
function Segmented({ label, options, value, onChange, size = 'md' }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex max-w-full overflow-x-auto rounded-full bg-slate-100 p-1 ring-1 ring-slate-200/60 ring-inset"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            'rounded-full font-medium whitespace-nowrap text-slate-600 transition hover:text-slate-900',
            size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm',
            option.value === value && 'bg-white text-indigo-700 shadow-md shadow-slate-300/60',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Stat({ label, value, hint }) {
  return (
    <div className="min-w-0 rounded-xl bg-linear-to-br from-slate-50 to-white p-3 ring-1 ring-slate-200/70 ring-inset">
      <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</dt>
      <dd className="mt-1 truncate text-xl font-semibold text-slate-900 tabular-nums">{value}</dd>
      {hint && <dd className="text-xs text-slate-500">{hint}</dd>}
    </div>
  );
}

/**
 * Revenue, sales and orders over time (`analytics:read`). The period lives in the URL
 * (`?period=`, owned by the page); the metric is a local view choice.
 */
export default function SalesOverview({ period, onPeriodChange, className }) {
  const [metricValue, setMetricValue] = useState('revenue');
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();
  const { data, isLoading, isFetching, isError, refetch } = useGetSalesAnalyticsQuery(period);
  const metric = METRICS.find((m) => m.value === metricValue);
  const range = periodRange(period);

  return (
    <Widget
      title="Sales analytics"
      description={`Store time (Dhaka), ${range}.`}
      className={className}
      actions={
        <Segmented
          label="Period"
          options={PERIOD_OPTIONS}
          value={period}
          onChange={onPeriodChange}
        />
      }
    >
      {isLoading ? (
        <WidgetLoading label="Loading sales analytics…" rows={5} />
      ) : isError ? (
        <WidgetError what="Sales analytics" onRetry={refetch} />
      ) : (
        <div
          className={cn('space-y-5 px-5 pb-5', isFetching && 'opacity-60')}
          aria-busy={isFetching}
        >
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Revenue"
              value={formatMoney(data.totals.revenue)}
              hint={plural(data.totals.paidOrders, 'paid order')}
            />
            <Stat
              label="Sales"
              value={formatMoney(data.totals.sales)}
              hint="Ordered, not cancelled"
            />
            <Stat label="Orders" value={count.format(data.totals.orders)} hint="Not cancelled" />
            <Stat
              label="Avg. order"
              value={formatMoney(data.totals.averageOrderValue)}
              hint="Sales ÷ orders"
            />
          </dl>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented
              label="Chart shows"
              size="sm"
              options={METRICS}
              value={metricValue}
              onChange={setMetricValue}
            />
            <button
              type="button"
              aria-expanded={showTable}
              aria-controls={tableId}
              onClick={() => setShowTable((v) => !v)}
              className="text-sm font-medium text-brand-700 hover:underline"
            >
              {showTable ? 'Hide table' : 'Show as table'}
            </button>
          </div>

          <figure>
            <figcaption className="sr-only">
              {metric.label}, {range}. The figures are in the table below.
            </figcaption>
            <AreaChart
              period={period}
              label={metric.label}
              format={metric.format}
              axisFormat={metric.axis}
              buckets={data.buckets.map((b) => ({
                start: b.start,
                value: b[metric.value],
                detail: metric.detail?.(b),
              }))}
            />
          </figure>

          <div id={tableId} className={showTable ? 'max-h-72 overflow-auto' : 'sr-only'}>
            <table className="min-w-full text-sm">
              <caption className="sr-only">Sales analytics, {range}</caption>
              <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-600 uppercase">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Period
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Revenue
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Sales
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Orders
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {[...data.buckets].reverse().map((b) => (
                  <tr key={b.start}>
                    <th scope="row" className="px-3 py-2 text-left font-normal text-slate-700">
                      {bucketTitle(period, b.start)}
                    </th>
                    <td className="px-3 py-2 text-right">{formatMoney(b.revenue)}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(b.sales)}</td>
                    <td className="px-3 py-2 text-right">{count.format(b.orders)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-slate-500">
            Revenue: paid orders (cash recorded or payment verified), by payment date. Sales and
            orders: orders placed, without cancelled ones. Refunds are not deducted (not available
            yet).
            {data.otherCurrencyOrders > 0 &&
              ` ${plural(data.otherCurrencyOrders, 'order')} in another currency ${
                data.otherCurrencyOrders === 1 ? 'is' : 'are'
              } not included.`}
          </p>
        </div>
      )}
    </Widget>
  );
}
