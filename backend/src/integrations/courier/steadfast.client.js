import { env } from '../../config/env.js';

/**
 * Steadfast Courier API client (server only). Endpoints, headers and fields follow Steadfast's
 * published Postman documentation ("SteadFast API Documentation"):
 * - base URL `STEADFAST_BASE_URL` (default https://portal.packzy.com/api/v1)
 * - headers `api-key` and `secret-key` on every request, JSON bodies
 * - POST /create_order, POST /create_order/bulk-order (a bare array, at most 500),
 *   GET /status_by_cid/{id}, GET /trackings_by_invoice/{invoice}, GET /get_balance,
 *   GET /fraud_check/{phone}
 * Nothing else is called. The credentials are read from the environment for each request and
 * never appear in errors, logs or return values.
 *
 * Errors are SteadfastError with a `kind`:
 * - `rejected`: Steadfast answered 4xx (or 2xx without the expected data): nothing was done
 * - `unavailable`: timeout, network failure, 5xx or an unreadable answer: the outcome is
 *   unknown (a create may have succeeded)
 * - `not_configured`: no credentials on this server
 */
export class SteadfastError extends Error {
  constructor(kind, message, { httpStatus = null, providerMessage = null } = {}) {
    super(message);
    this.name = 'SteadfastError';
    this.kind = kind;
    this.httpStatus = httpStatus;
    // A short, safe text from Steadfast's answer (never a header or credential).
    this.providerMessage = providerMessage;
  }
}

let testFetch = null;

export const isSteadfastConfigured = () =>
  Boolean(env.STEADFAST_API_KEY && env.STEADFAST_SECRET_KEY);

/** Steadfast's message from an error body: `message`, `errors` or `error`, as short text. */
function messageOf(body) {
  if (!body || typeof body !== 'object') return null;
  const parts = [];
  if (typeof body.message === 'string') parts.push(body.message);
  const errors = body.errors ?? body.error;
  if (typeof errors === 'string') parts.push(errors);
  else if (Array.isArray(errors)) parts.push(...errors.filter((e) => typeof e === 'string'));
  else if (errors && typeof errors === 'object') {
    for (const value of Object.values(errors)) {
      if (typeof value === 'string') parts.push(value);
      else if (Array.isArray(value)) parts.push(...value.filter((e) => typeof e === 'string'));
    }
  }
  const text = parts.join(' ').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 300) : null;
}

async function call(method, path, body) {
  if (!isSteadfastConfigured()) {
    throw new SteadfastError('not_configured', 'Steadfast is not configured on this server');
  }
  const fetchImpl = testFetch ?? globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.STEADFAST_TIMEOUT_MS);
  let res;
  try {
    res = await fetchImpl(`${env.STEADFAST_BASE_URL}${path}`, {
      method,
      headers: {
        'api-key': env.STEADFAST_API_KEY,
        'secret-key': env.STEADFAST_SECRET_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: controller.signal,
    });
  } catch (err) {
    const timedOut = err?.name === 'AbortError';
    throw new SteadfastError(
      'unavailable',
      timedOut ? 'Steadfast did not answer in time' : 'Steadfast could not be reached',
    );
  } finally {
    clearTimeout(timer);
  }

  let data;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (res.status >= 500) {
    throw new SteadfastError('unavailable', 'Steadfast had a server error', {
      httpStatus: res.status,
      providerMessage: messageOf(data),
    });
  }
  if (res.status >= 400) {
    throw new SteadfastError('rejected', 'Steadfast refused the request', {
      httpStatus: res.status,
      providerMessage: messageOf(data),
    });
  }
  if (!data || typeof data !== 'object') {
    throw new SteadfastError('unavailable', 'Steadfast sent an unreadable answer', {
      httpStatus: res.status,
    });
  }
  return data;
}

/** POST /create_order → `consignment` ({ consignment_id, tracking_code, status, ... }). */
export async function createOrder(order) {
  const data = await call('POST', '/create_order', order);
  const consignment = data.consignment;
  if (
    !consignment ||
    consignment.consignment_id === undefined ||
    consignment.consignment_id === null
  ) {
    // 200 without a consignment: Steadfast answered but did not create one.
    throw new SteadfastError('rejected', 'Steadfast did not create the consignment', {
      httpStatus: 200,
      providerMessage: messageOf(data),
    });
  }
  return consignment;
}

/**
 * POST /create_order/bulk-order with a bare array (at most 500). Returns `data`: one entry per
 * order with invoice, consignment_id, tracking_code, status and error (per-entry success is
 * checked by the caller: a consignment_id means it was created).
 */
export async function createBulkOrders(orders) {
  const data = await call('POST', '/create_order/bulk-order', orders);
  if (!Array.isArray(data.data)) {
    throw new SteadfastError('unavailable', 'Steadfast sent an unexpected bulk answer', {
      httpStatus: 200,
    });
  }
  return data.data;
}

/** GET /status_by_cid/{id} → the delivery status string. */
export async function statusByConsignmentId(consignmentId) {
  const data = await call('GET', `/status_by_cid/${encodeURIComponent(consignmentId)}`);
  if (typeof data.delivery_status !== 'string') {
    throw new SteadfastError('unavailable', 'Steadfast sent no delivery status', {
      httpStatus: 200,
      providerMessage: messageOf(data),
    });
  }
  return data.delivery_status;
}

/** GET /trackings_by_invoice/{invoice} → the tracking events (array, possibly empty). */
export async function trackingsByInvoice(invoice) {
  const data = await call('GET', `/trackings_by_invoice/${encodeURIComponent(invoice)}`);
  if (!Array.isArray(data.tracking)) {
    throw new SteadfastError('unavailable', 'Steadfast sent no tracking list', {
      httpStatus: 200,
      providerMessage: messageOf(data),
    });
  }
  return data.tracking;
}

/** GET /get_balance → current balance (taka, as Steadfast reports it). */
export async function getBalance() {
  const data = await call('GET', '/get_balance');
  if (typeof data.current_balance !== 'number') {
    throw new SteadfastError('unavailable', 'Steadfast sent no balance', { httpStatus: 200 });
  }
  return data.current_balance;
}

/** GET /fraud_check/{phone} → { total_parcels, total_delivered, total_cancelled, ... }. */
export async function fraudCheck(phone) {
  const data = await call('GET', `/fraud_check/${encodeURIComponent(phone)}`);
  const count = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
  const result = {
    totalParcels: count(data.total_parcels),
    delivered: count(data.total_delivered),
    cancelled: count(data.total_cancelled),
    reports: Array.isArray(data.total_fraud_reports) ? data.total_fraud_reports.length : null,
  };
  if (result.totalParcels === null || result.delivered === null || result.cancelled === null) {
    throw new SteadfastError('unavailable', 'Steadfast sent an unexpected answer', {
      httpStatus: 200,
    });
  }
  return result;
}

/**
 * TEST DOUBLE HOOK: automated tests only. `fake(url, init)` has fetch's shape and returns
 * `{ status, json() }`; null restores the real fetch. Tests never reach Steadfast.
 */
export function setSteadfastFetchForTesting(fake) {
  testFetch = fake;
}
