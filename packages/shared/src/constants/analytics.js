// Sales analytics (admin dashboard, `analytics:read`). Shared by the API (bucketing) and the SPA
// (period filter, labels). All figures are computed by the API from the orders collection.

/** Chart granularity: one bar per day, week, month or year. */
export const ANALYTICS_PERIODS = Object.freeze({
  DAILY: 'daily',
  WEEKLY: 'weekly',
  MONTHLY: 'monthly',
  YEARLY: 'yearly',
});

/** How many buckets each period shows, ending with the current one. */
export const ANALYTICS_BUCKETS = Object.freeze({
  [ANALYTICS_PERIODS.DAILY]: 30,
  [ANALYTICS_PERIODS.WEEKLY]: 12,
  [ANALYTICS_PERIODS.MONTHLY]: 12,
  [ANALYTICS_PERIODS.YEARLY]: 5,
});

/**
 * Days, weeks, months and years are counted in the store's time zone (Asia/Dhaka, UTC+6, no
 * daylight saving time). Weeks start on Saturday, as the Bangladeshi working week does.
 */
export const STORE_TIME_ZONE = 'Asia/Dhaka';
export const STORE_UTC_OFFSET = '+06:00';
export const STORE_UTC_OFFSET_MINUTES = 360;
export const ANALYTICS_WEEK_START = 'saturday';

export const TOP_PRODUCTS_LIMIT = Object.freeze({ DEFAULT: 5, MAX: 10 });
