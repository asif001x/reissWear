/**
 * TEST DOUBLE: an in-memory Steadfast for the courier tests (installed with
 * setSteadfastFetchForTesting). It answers the documented endpoints with the documented
 * shapes; nothing ever reaches the real Steadfast and no real credentials are used.
 *
 * `fake.next(response)` queues a one-off answer for the next request: `{ status, body }`,
 * `'timeout'` (the request is aborted), `'network'` (connection error) or
 * `{ created: 'timeout' }` (Steadfast creates the parcel, but the answer never arrives).
 */
export function createFakeSteadfast({ apiKey, secretKey } = {}) {
  const byInvoice = new Map(); // invoice → consignment
  const statuses = new Map(); // consignment id → delivery status
  const queue = [];
  const calls = [];
  let nextId = 900001;

  const create = (order) => {
    const consignment = {
      consignment_id: nextId,
      invoice: order.invoice,
      tracking_code: `TRK${nextId}`,
      recipient_name: order.recipient_name,
      recipient_phone: order.recipient_phone,
      recipient_address: order.recipient_address,
      cod_amount: order.cod_amount,
      status: 'in_review',
      note: order.note ?? null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    nextId += 1;
    byInvoice.set(order.invoice, consignment);
    statuses.set(String(consignment.consignment_id), 'in_review');
    return consignment;
  };

  const reply = (status, body) => ({ status, json: async () => body });
  const abort = () => {
    const err = new Error('The operation was aborted');
    err.name = 'AbortError';
    return err;
  };

  async function fetch(url, init = {}) {
    const { pathname } = new URL(url);
    const path = pathname.replace(/^\/api\/v1/, '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, path, headers: init.headers, body });

    const queued = queue.shift();
    if (queued === 'timeout') throw abort();
    if (queued === 'network') throw new TypeError('fetch failed');
    if (queued?.created === 'timeout') {
      if (path === '/create_order') create(body);
      if (path === '/create_order/bulk-order') body.forEach(create);
      throw abort();
    }
    if (queued) return reply(queued.status, queued.body);

    if (
      apiKey &&
      (init.headers['api-key'] !== apiKey || init.headers['secret-key'] !== secretKey)
    ) {
      return reply(401, { status: 401, message: 'Unauthorized' });
    }
    if (init.method === 'POST' && path === '/create_order') {
      if (!body.recipient_phone) {
        return reply(422, {
          status: 422,
          errors: { recipient_phone: ['The recipient phone field is required.'] },
        });
      }
      if (byInvoice.has(body.invoice)) {
        return reply(422, {
          status: 422,
          errors: { invoice: ['The invoice has already been taken.'] },
        });
      }
      return reply(200, {
        status: 200,
        message: 'Consignment has been created successfully.',
        consignment: create(body),
      });
    }
    if (init.method === 'POST' && path === '/create_order/bulk-order') {
      const data = body.map((order) => {
        if (byInvoice.has(order.invoice)) {
          return {
            ...order,
            status: null,
            consignment_id: null,
            tracking_code: null,
            error: '["THIS_INVOICE_ALREADY_EXISTS"]',
          };
        }
        const c = create(order);
        return {
          ...order,
          cod_amount: String(order.cod_amount),
          status: 'success',
          consignment_id: c.consignment_id,
          tracking_code: c.tracking_code,
          error: null,
        };
      });
      return reply(200, { status: 200, message: 'We have a response for you.', data });
    }
    let match = /^\/status_by_cid\/(\d+)$/.exec(path);
    if (match) {
      return statuses.has(match[1])
        ? reply(200, { status: 200, delivery_status: statuses.get(match[1]) })
        : reply(404, { status: 404, message: 'Consignment not found' });
    }
    match = /^\/trackings_by_invoice\/(.+)$/.exec(path);
    if (match) {
      const c = byInvoice.get(decodeURIComponent(match[1]));
      return reply(200, {
        status: 200,
        tracking: c
          ? [
              {
                id: 1,
                consignment_id: c.consignment_id,
                text: 'Consignment created by Sender(API).',
              },
            ]
          : [],
      });
    }
    if (path === '/get_balance') return reply(200, { status: 200, current_balance: 1500 });
    match = /^\/fraud_check\/(\d+)$/.exec(path);
    if (match) {
      return reply(200, {
        total_parcels: 5,
        total_delivered: 4,
        total_cancelled: 1,
        total_fraud_reports: [],
      });
    }
    return reply(404, { status: 404, message: 'Not found' });
  }

  return {
    fetch,
    calls,
    callsTo: (method, prefix) =>
      calls.filter((c) => c.method === method && c.path.startsWith(prefix)),
    next: (response) => queue.push(response),
    /** Steadfast changes a parcel's status (what GET /status_by_cid then reports). */
    setStatus: (consignmentId, status) => statuses.set(String(consignmentId), status),
    consignmentOf: (invoice) => byInvoice.get(invoice),
  };
}
