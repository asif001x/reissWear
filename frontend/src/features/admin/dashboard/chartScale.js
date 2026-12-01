import { ANALYTICS_PERIODS as P, STORE_TIME_ZONE } from '@shop/shared/constants/analytics';

/**
 * A "nice" axis maximum at or above `value` (1, 2, 2.5 or 5 × a power of ten), so the
 * gridlines fall on round numbers. 0 (an empty period) gets an axis of 1.
 */
export function niceMax(value) {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= value);
  return step * power;
}

const fmt = (options) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: STORE_TIME_ZONE, ...options });

const SHORT = {
  [P.DAILY]: fmt({ day: 'numeric', month: 'short' }),
  [P.WEEKLY]: fmt({ day: 'numeric', month: 'short' }),
  [P.MONTHLY]: fmt({ month: 'short' }),
  [P.YEARLY]: fmt({ year: 'numeric' }),
};

const LONG = {
  [P.DAILY]: fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
  [P.WEEKLY]: fmt({ day: 'numeric', month: 'short', year: 'numeric' }),
  [P.MONTHLY]: fmt({ month: 'long', year: 'numeric' }),
  [P.YEARLY]: fmt({ year: 'numeric' }),
};

/** Axis label of a bucket start (store time zone). */
export const bucketLabel = (period, start) => SHORT[period].format(new Date(start));

/** Full label for tooltips and the table. */
export function bucketTitle(period, start) {
  const text = LONG[period].format(new Date(start));
  return period === P.WEEKLY ? `Week of ${text}` : text;
}

/** Which bucket indexes get an axis label: about eight, always including the latest. */
export function labelledIndexes(count) {
  const every = Math.max(1, Math.ceil(count / 8));
  const last = count - 1;
  return new Set(
    Array.from({ length: count }, (_, i) => i).filter((i) => (last - i) % every === 0),
  );
}

/**
 * Smooth SVG path through `points` ([x, y]) with monotone cubic interpolation (Fritsch–Carlson):
 * the curve never overshoots between two points, so it never dips below zero or invents a peak.
 */
export function smoothPath(points) {
  if (!points.length) return '';
  if (points.length === 1) return `M${points[0][0]},${points[0][1]}`;
  const n = points.length;
  const dx = [];
  const slope = [];
  for (let i = 0; i < n - 1; i += 1) {
    dx[i] = points[i + 1][0] - points[i][0];
    slope[i] = (points[i + 1][1] - points[i][1]) / dx[i];
  }
  const tangent = [slope[0]];
  for (let i = 1; i < n - 1; i += 1) {
    tangent[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  }
  tangent[n - 1] = slope[n - 2];
  for (let i = 0; i < n - 1; i += 1) {
    if (slope[i] === 0) {
      tangent[i] = 0;
      tangent[i + 1] = 0;
    } else {
      const a = tangent[i] / slope[i];
      const b = tangent[i + 1] / slope[i];
      const h = a * a + b * b;
      if (h > 9) {
        const t = 3 / Math.sqrt(h);
        tangent[i] = t * a * slope[i];
        tangent[i + 1] = t * b * slope[i];
      }
    }
  }
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < n - 1; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const h = dx[i] / 3;
    d += `C${x0 + h},${y0 + tangent[i] * h} ${x1 - h},${y1 - tangent[i + 1] * h} ${x1},${y1}`;
  }
  return d;
}

/**
 * Change of the current bucket against the previous one (real figures from the series), or
 * null when there is nothing to compare with (the previous bucket is zero).
 */
export function changeOf(series) {
  if (!series || series.length < 2) return null;
  const [previous, current] = series.slice(-2);
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
}
