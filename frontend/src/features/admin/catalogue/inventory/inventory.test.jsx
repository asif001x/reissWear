import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { SYSTEM_ROLE_PERMISSIONS } from '@shop/shared/constants/roles';
import {
  apiError,
  apiResponse,
  callsTo,
  mockApi,
  renderRoute,
} from '../../../../test/renderRoute.jsx';
import {
  apiPage,
  pageMeta,
  sessionAs,
  signedInStaff,
  staffUser,
  staffWith,
} from '../../test/fixtures.js';
import { brandsPage, inventoryRow, movement, product, treeResponse } from '../test/fixtures.js';

const owner = staffUser();
const LIST = 'GET /admin/inventory';
const ADJUST = 'POST /admin/inventory/adjust';
const MOVEMENTS = 'GET /admin/inventory/movements';

function renderAt(path, handlers = {}, user = owner) {
  const api = mockApi({
    ...sessionAs(user),
    'GET /admin/categories/tree': treeResponse,
    'GET /admin/brands': () => brandsPage(),
    [LIST]: () => apiPage([inventoryRow()], pageMeta(1, { limit: 25 })),
    [MOVEMENTS]: () => apiPage([movement()], pageMeta(1)),
    ...handlers,
  });
  return { api, ...renderRoute(path, { preloadedState: signedInStaff(user) }) };
}

const adjusted = (stock, replayed = false) =>
  apiResponse(
    {
      movement: movement({ stockAfter: stock }),
      variant: { id: 'f10000000000000000000001', sku: 'TEE-WHITE', stock, stockStatus: 'in_stock' },
      replayed,
    },
    { status: replayed ? 200 : 201 },
  );

async function openAdjust(user) {
  await user.click(await screen.findByRole('button', { name: 'Adjust stock of TEE-WHITE' }));
  return screen.getByRole('dialog', { name: 'Adjust stock: TEE-WHITE' });
}

describe('inventory page', () => {
  it('lists stock per variant and filters through the URL', async () => {
    const user = userEvent.setup();
    const { api, router } = renderAt('/admin/inventory');
    const table = await screen.findByRole('table', { name: 'Stock levels' });
    expect(within(table).getByRole('link', { name: 'Organic Tee' })).toHaveAttribute(
      'href',
      '/admin/products/f00000000000000000000001?tab=inventory',
    );
    expect(within(table).getByText('Low stock')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Stock'), 'out');
    await waitFor(() => expect(router.state.location.search).toBe('?stock=out'));
    expect(callsTo(api, LIST).at(-1).params).toEqual({ page: 1, limit: 25, stock: 'out' });
  });

  it('order managers see stock but cannot adjust it', async () => {
    renderAt('/admin/inventory', {}, staffWith(SYSTEM_ROLE_PERMISSIONS.order_manager));
    await screen.findByRole('table', { name: 'Stock levels' });
    expect(screen.queryByRole('button', { name: /Adjust/ })).not.toBeInTheDocument();
  });

  it('needs inventory:read', async () => {
    const { api } = renderAt('/admin/inventory', {}, staffWith([]));
    expect(await screen.findByText("You don't have access")).toBeInTheDocument();
    expect(callsTo(api, LIST)).toHaveLength(0);
  });

  it('the history view lists movements and filters by reason', async () => {
    const user = userEvent.setup();
    const { api } = renderAt('/admin/inventory?view=history');
    const table = await screen.findByRole('table', { name: 'Stock history' });
    expect(within(table).getByText('+10')).toBeInTheDocument();
    expect(within(table).getByText('Restock')).toBeInTheDocument();
    expect(within(table).getByText('Delivery 42')).toBeInTheDocument();
    expect(within(table).getByText('Grace Hopper')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Reason'), 'damaged');
    await waitFor(() =>
      expect(callsTo(api, MOVEMENTS).at(-1).params).toEqual({
        page: 1,
        limit: 20,
        reason: 'damaged',
      }),
    );
  });
});

describe('stock adjustment dialog', () => {
  it('adds stock with a reason and an Idempotency-Key, and shows the new level', async () => {
    const user = userEvent.setup();
    const { api } = renderAt('/admin/inventory', { [ADJUST]: () => adjusted(13) });
    const dialog = await openAdjust(user);
    expect(within(dialog).getByText('3')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Quantity'), '10');
    expect(within(dialog).getByText('13')).toBeInTheDocument(); // preview
    await user.type(within(dialog).getByLabelText('Note'), 'Delivery 42');
    await user.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));
    await waitFor(() => expect(callsTo(api, ADJUST)).toHaveLength(1));
    const [request] = callsTo(api, ADJUST);
    expect(request.data).toEqual({
      productId: 'f00000000000000000000001',
      variantId: 'f10000000000000000000001',
      delta: 10,
      reason: 'restock',
      note: 'Delivery 42',
    });
    expect(request.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText('Stock for TEE-WHITE is now 13.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('removing offers removal reasons; "set" sends the counted quantity', async () => {
    const user = userEvent.setup();
    const { api } = renderAt('/admin/inventory', { [ADJUST]: () => adjusted(1) });
    const dialog = await openAdjust(user);
    await user.selectOptions(within(dialog).getByLabelText('Change'), 'remove');
    const reasons = within(within(dialog).getByLabelText('Reason')).getAllByRole('option');
    expect(reasons.map((o) => o.textContent)).toEqual([
      'Damaged',
      'Lost or stolen',
      'Count correction',
    ]);
    await user.selectOptions(within(dialog).getByLabelText('Change'), 'set');
    await user.type(within(dialog).getByLabelText('Counted quantity'), '1');
    await user.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));
    await waitFor(() =>
      expect(callsTo(api, ADJUST)[0].data).toMatchObject({ setTo: 1, reason: 'correction' }),
    );
  });

  it('a retry after a network failure reuses the key; a changed request gets a new one', async () => {
    const user = userEvent.setup();
    let calls = 0;
    const { api } = renderAt('/admin/inventory', {
      [ADJUST]: () => {
        calls += 1;
        // The first attempt times out; the second answers that it was already applied.
        if (calls === 1) throw new Error('timeout');
        return calls === 2 ? adjusted(13, true) : adjusted(15);
      },
    });
    const dialog = await openAdjust(user);
    await user.type(within(dialog).getByLabelText('Quantity'), '10');
    await user.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));
    expect(await within(dialog).findByText(/Unable to reach the server/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));
    expect(await screen.findByText(/already applied/)).toBeInTheDocument();
    const [first, second] = callsTo(api, ADJUST);
    expect(second.headers['Idempotency-Key']).toBe(first.headers['Idempotency-Key']);

    const again = await openAdjust(user);
    await user.type(within(again).getByLabelText('Quantity'), '2');
    await user.click(within(again).getByRole('button', { name: 'Save adjustment' }));
    await waitFor(() => expect(callsTo(api, ADJUST)).toHaveLength(3));
    expect(callsTo(api, ADJUST)[2].headers['Idempotency-Key']).not.toBe(
      first.headers['Idempotency-Key'],
    );
  });

  it('validates before sending and shows refusals from the API', async () => {
    const user = userEvent.setup();
    const { api } = renderAt('/admin/inventory', {
      [ADJUST]: () =>
        apiError(409, 'INSUFFICIENT_STOCK', 'Only 3 in stock: cannot remove 5', { stock: 3 }),
    });
    const dialog = await openAdjust(user);
    await user.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));
    expect(callsTo(api, ADJUST)).toHaveLength(0);
    expect(within(dialog).getByLabelText('Quantity')).toHaveAttribute('aria-invalid', 'true');

    await user.selectOptions(within(dialog).getByLabelText('Change'), 'remove');
    await user.type(within(dialog).getByLabelText('Quantity'), '5');
    await user.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));
    expect(await within(dialog).findByText('Only 3 in stock: cannot remove 5')).toBeInTheDocument();
  });
});

describe('product inventory tab', () => {
  it('shows each variant with Adjust and the product stock history', async () => {
    const p = product();
    const { api } = renderAt(`/admin/products/${p.id}?tab=inventory`, {
      [`GET /admin/products/${p.id}`]: () => apiResponse({ product: p }),
    });
    const levels = await screen.findByRole('table', { name: 'Stock levels' });
    expect(within(levels).getByText('TEE-WHITE')).toBeInTheDocument();
    expect(
      within(levels).getByRole('button', { name: 'Adjust stock of TEE-WHITE' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('table', { name: 'Stock history of this product' }),
    ).toBeInTheDocument();
    expect(callsTo(api, MOVEMENTS)[0].params).toMatchObject({ productId: p.id });
  });
});
