import { createHash } from 'node:crypto';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ORDER_LIMIT_MODES, ORDER_LIMITS_BOUNDS } from '@shop/shared/constants/settings';
import { ApiError } from '../../lib/ApiError.js';
import { getOrderLimits } from '../settings/settings.service.js';
import { OrderLimitCounter } from './orderLimitCounter.model.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
// Order times are kept for the longest window an admin can choose, so a longer window set
// later still sees them.
const KEEP_MS = ORDER_LIMITS_BOUNDS.WINDOW_HOURS_MAX * HOUR;
const MAX_KEPT = ORDER_LIMITS_BOUNDS.MAX_ORDERS_MAX;

const BASIS = Object.freeze({ DEVICE: 'device', IP: 'ip' });
const FROM = {
  [BASIS.DEVICE]: 'from this browser',
  [BASIS.IP]: 'from this internet connection',
};

/** `device:<sha256>` / `ip:<sha256>`: counters never hold the raw device id or IP address. */
export const counterKey = (basis, value) =>
  `${basis}:${createHash('sha256').update(String(value)).digest('hex')}`;

/** The counters the mode checks: the browser, the IP address, or both. */
function countersFor(client, mode) {
  const keys = [];
  if (mode !== ORDER_LIMIT_MODES.IP && client.deviceId) {
    keys.push({ basis: BASIS.DEVICE, key: counterKey(BASIS.DEVICE, client.deviceId) });
  }
  if (mode !== ORDER_LIMIT_MODES.DEVICE && client.ip) {
    keys.push({ basis: BASIS.IP, key: counterKey(BASIS.IP, client.ip) });
  }
  return keys;
}

/** "in about 40 minutes" / "in about 3 hours" (no time zone needed). */
function waitText(ms) {
  const minutes = Math.max(1, Math.ceil(ms / MINUTE));
  if (minutes < 60) return `in about ${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.ceil(minutes / 60);
  return `in about ${hours} hour${hours === 1 ? '' : 's'}`;
}

function limitReached(limits, blocked, now) {
  // With both counters full, the customer can order once the later one has room again.
  const last = blocked.reduce((a, b) => (b.retryAt > a.retryAt ? b : a));
  const orders = `${limits.maxOrders} order${limits.maxOrders === 1 ? '' : 's'}`;
  const hours = `${limits.windowHours} hour${limits.windowHours === 1 ? '' : 's'}`;
  return new ApiError(
    429,
    ERROR_CODES.ORDER_LIMIT_REACHED,
    `You have reached the limit of ${orders} in ${hours} ${FROM[last.basis]}. ` +
      `You can order again ${waitText(last.retryAt - now)}. If you need help, please contact us.`,
    [
      {
        path: 'order',
        basis: last.basis,
        retryAt: new Date(last.retryAt).toISOString(),
        maxOrders: limits.maxOrders,
        windowHours: limits.windowHours,
      },
    ],
  );
}

/**
 * The order limit (`order_limits` setting), checked and counted inside the order's
 * transaction, after every other check: only placed orders count (a refused or failed order
 * rolls back with its count), and a replayed order (same Idempotency-Key) never gets here.
 *
 * Concurrency: every order from a client rewrites that client's counter document, so two
 * concurrent orders conflict on it (MongoDB write conflict). The transaction is retried
 * (`withTransaction`) and the retry reads the other order's count, so concurrent requests
 * cannot both pass a full counter.
 *
 * @param {{ deviceId?: string, ip?: string } | null} client from the `orderClient` middleware;
 *   null when the app does not track clients (then nothing is limited)
 * @throws {ApiError} 429 ORDER_LIMIT_REACHED with `details[0].retryAt`
 */
export async function enforceOrderLimit(client, { session, now = new Date() }) {
  if (!client) return;
  const limits = await getOrderLimits({ session });
  if (!limits.enabled) return;
  const keys = countersFor(client, limits.mode);
  if (!keys.length) return;

  const time = now.getTime();
  const windowStart = time - limits.windowHours * HOUR;
  const counters = [];
  for (const { basis, key } of keys) {
    const doc = await OrderLimitCounter.findOne({ key }).session(session).lean();
    const hits = (doc?.hits ?? []).map((h) => new Date(h).getTime()).sort((a, b) => a - b);
    counters.push({ basis, key, hits });
  }

  const blocked = [];
  for (const { basis, hits } of counters) {
    const recent = hits.filter((h) => h > windowStart);
    if (recent.length >= limits.maxOrders) {
      // Room again once enough of the recent orders have left the window.
      const freedBy = recent[recent.length - limits.maxOrders];
      blocked.push({ basis, retryAt: freedBy + limits.windowHours * HOUR });
    }
  }
  if (blocked.length) throw limitReached(limits, blocked, time);

  for (const { key, hits } of counters) {
    const kept = [...hits.filter((h) => h > time - KEEP_MS), time].slice(-MAX_KEPT);
    await OrderLimitCounter.updateOne(
      { key },
      {
        $set: { hits: kept.map((h) => new Date(h)), expiresAt: new Date(time + KEEP_MS) },
      },
      { upsert: true, session },
    );
  }
}
