import { ANALYTICS_PERIODS as P } from '@shop/shared/constants/analytics';

export const PERIOD_OPTIONS = [
  { value: P.DAILY, label: 'Daily', range: 'last 30 days' },
  { value: P.WEEKLY, label: 'Weekly', range: 'last 12 weeks' },
  { value: P.MONTHLY, label: 'Monthly', range: 'last 12 months' },
  { value: P.YEARLY, label: 'Yearly', range: 'last 5 years' },
];

/** The period in the URL (`?period=`), or daily. */
export const periodFrom = (searchParams) => {
  const value = searchParams.get('period');
  return PERIOD_OPTIONS.some((o) => o.value === value) ? value : P.DAILY;
};

export const periodRange = (period) => PERIOD_OPTIONS.find((o) => o.value === period).range;

/** The total-orders card and the recent-orders table use the same request. */
export const RECENT_ORDERS_ARGS = Object.freeze({ limit: 5 });

/** One bucket of each period, for "this day vs the previous one". */
export const PERIOD_UNITS = Object.freeze({
  daily: 'day',
  weekly: 'week',
  monthly: 'month',
  yearly: 'year',
});
