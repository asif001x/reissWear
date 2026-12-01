import {
  ANALYTICS_BUCKETS,
  ANALYTICS_PERIODS,
  STORE_UTC_OFFSET_MINUTES,
} from '@shop/shared/constants/analytics';

const OFFSET_MS = STORE_UTC_OFFSET_MINUTES * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** `$dateTrunc` unit of each period (the pipeline and `bucketStarts` must agree). */
export const TRUNC_UNIT = Object.freeze({
  [ANALYTICS_PERIODS.DAILY]: 'day',
  [ANALYTICS_PERIODS.WEEKLY]: 'week',
  [ANALYTICS_PERIODS.MONTHLY]: 'month',
  [ANALYTICS_PERIODS.YEARLY]: 'year',
});

/** Start (UTC instant) of the store-local day/week/month/year that contains `now`. */
function currentStart(period, now) {
  // Store-local wall clock read through the UTC getters (the store's offset has no DST).
  const local = new Date(now.getTime() + OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const d = local.getUTCDate();
  let start;
  if (period === ANALYTICS_PERIODS.YEARLY) start = Date.UTC(y, 0, 1);
  else if (period === ANALYTICS_PERIODS.MONTHLY) start = Date.UTC(y, m, 1);
  else if (period === ANALYTICS_PERIODS.WEEKLY) {
    // Weeks start on Saturday (getUTCDay() 6).
    start = Date.UTC(y, m, d) - ((local.getUTCDay() + 1) % 7) * DAY_MS;
  } else start = Date.UTC(y, m, d);
  return {
    local: new Date(start),
    toUtc: (localDate) => new Date(localDate.getTime() - OFFSET_MS),
  };
}

/** Shifts a store-local bucket start back by `steps` buckets. */
function stepBack(period, local, steps) {
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  if (period === ANALYTICS_PERIODS.YEARLY) return new Date(Date.UTC(y - steps, 0, 1));
  if (period === ANALYTICS_PERIODS.MONTHLY) return new Date(Date.UTC(y, m - steps, 1));
  const days = period === ANALYTICS_PERIODS.WEEKLY ? 7 : 1;
  return new Date(local.getTime() - steps * days * DAY_MS);
}

/**
 * The bucket starts (UTC instants, oldest first) of `period`, ending with the bucket that
 * contains `now`. They equal what `$dateTrunc` returns with the store's offset.
 */
export function bucketStarts(period, now = new Date()) {
  const count = ANALYTICS_BUCKETS[period];
  const { local, toUtc } = currentStart(period, now);
  return Array.from({ length: count }, (_, i) => toUtc(stepBack(period, local, count - 1 - i)));
}
