import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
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
import {
  CATEGORIES,
  brandsPage,
  product,
  productImage,
  productSummary,
  treeResponse,
  variableProduct,
  variant,
} from '../test/fixtures.js';

const owner = staffUser();
const LIST = 'GET /admin/products';

function renderAt(path, handlers = {}, user = owner) {
  const api = mockApi({
    ...sessionAs(user),
    'GET /admin/categories/tree': treeResponse,
    'GET /admin/brands': () => brandsPage(),
    ...handlers,
  });
  return { api, ...renderRoute(path, { preloadedState: signedInStaff(user) }) };
}

const detail = (p) => ({ [`GET /admin/products/${p.id}`]: () => apiResponse({ product: p }) });
const patchEcho = (p) => ({
  [`PATCH /admin/products/${p.id}`]: (config) =>
    apiResponse({ product: { ...p, ...config.data, updatedAt: `${Math.random()}` } }),
});

describe('products list', () => {
  it('shows name, SKUs, status, category, price range and stock warnings', async () => {
    renderAt('/admin/products', {
      [LIST]: () =>
        apiPage([productSummary(variableProduct()), productSummary(product())], pageMeta(2)),
    });
    const table = await screen.findByRole('table', { name: 'Products' });
    const [, hoodie, tee] = within(table).getAllByRole('row');
    expect(within(hoodie).getByRole('link', { name: 'Hoodie' })).toHaveAttribute(
      'href',
      '/admin/products/f00000000000000000000002',
    );
    expect(within(hoodie).getByText('H-S-RED, H-M-RED')).toBeInTheDocument();
    expect(within(hoodie).getByText('৳88 – ৳92')).toBeInTheDocument();
    expect(within(hoodie).getByText('1 out')).toBeInTheDocument();
    expect(within(hoodie).getByText('1 low')).toBeInTheDocument();
    expect(within(tee).getByText('Draft')).toBeInTheDocument();
    expect(within(tee).getByText('৳38')).toBeInTheDocument();
  });

  it('filters by status, category, stock and sort through the URL', async () => {
    const user = userEvent.setup();
    const { api, router } = renderAt('/admin/products', {
      [LIST]: () => apiPage([productSummary()], pageMeta(1)),
    });
    await screen.findByRole('table', { name: 'Products' });
    await user.selectOptions(screen.getByLabelText('Status'), 'active');
    await waitFor(() => expect(screen.getByLabelText('Category')).toBeEnabled());
    await user.selectOptions(screen.getByLabelText('Category'), CATEGORIES.tops.id);
    await user.selectOptions(screen.getByLabelText('Stock'), 'low');
    await user.selectOptions(screen.getByLabelText('Sort by'), 'minPrice');
    await user.type(screen.getByRole('searchbox'), 'TEE-WHITE');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() =>
      expect(callsTo(api, LIST).at(-1).params).toEqual({
        page: 1,
        limit: 20,
        q: 'TEE-WHITE',
        status: 'active',
        categoryId: CATEGORIES.tops.id,
        stock: 'low',
        sort: 'minPrice',
      }),
    );
    expect(router.state.location.search).toContain('stock=low');
  });

  it('empty state, and no access without product:read', async () => {
    renderAt('/admin/products', { [LIST]: () => apiPage([], pageMeta(0)) });
    expect(await screen.findByText('No products yet')).toBeInTheDocument();
  });

  it('is refused without product:read (and sends nothing)', async () => {
    const { api } = renderAt('/admin/products', {}, staffWith([P.CATEGORY_READ]));
    expect(await screen.findByText("You don't have access")).toBeInTheDocument();
    expect(callsTo(api, LIST)).toHaveLength(0);
  });
});

describe('create product', () => {
  it('validates, creates a draft and opens its variants tab', async () => {
    const user = userEvent.setup();
    const created = variableProduct({ variants: [], options: [] });
    const { api, router } = renderAt('/admin/products/new', {
      'POST /admin/products': () => apiResponse({ product: created }, { status: 201 }),
      ...detail(created),
    });
    await user.click(await screen.findByRole('button', { name: 'Create draft' }));
    expect(await screen.findByText('Name must be at least 2 characters')).toBeInTheDocument();
    expect(callsTo(api, 'POST /admin/products')).toHaveLength(0);

    await user.type(screen.getByLabelText('Name'), 'Hoodie');
    await user.click(screen.getByRole('radio', { name: /With variants/ }));
    await waitFor(() => expect(screen.getByLabelText('Category')).toBeEnabled());
    await user.selectOptions(screen.getByLabelText('Category'), CATEGORIES.tops.id);
    await user.type(screen.getByLabelText('Tags'), 'Fleece, warm');
    await user.click(screen.getByRole('button', { name: 'Create draft' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/admin/products/${created.id}`),
    );
    expect(router.state.location.search).toBe('?tab=variants');
    expect(callsTo(api, 'POST /admin/products')[0].data).toEqual({
      name: 'Hoodie',
      type: 'variable',
      categoryId: CATEGORIES.tops.id,
      brandId: null,
      shortDescription: '',
      description: '',
      tags: ['fleece', 'warm'],
      isFeatured: false,
    });
  });

  it('shows a taken slug next to the slug field', async () => {
    const user = userEvent.setup();
    renderAt('/admin/products/new', {
      'POST /admin/products': () =>
        apiError(409, 'DUPLICATE_RESOURCE', 'Slug taken', [
          { path: 'body.slug', message: 'This slug is already used by another product' },
        ]),
    });
    await user.type(await screen.findByLabelText('Name'), 'Organic Tee');
    await user.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(await screen.findByLabelText('Slug')).toHaveAccessibleDescription(
      'This slug is already used by another product',
    );
  });
});

describe('product details: status and publishing', () => {
  it('lists what blocks publishing and keeps Publish disabled', async () => {
    const user = userEvent.setup();
    const p = product({
      publishing: {
        ready: false,
        issues: [
          { path: 'images', message: 'Add at least one image' },
          { path: 'categoryId', message: 'Choose a category' },
        ],
      },
    });
    const { router } = renderAt(`/admin/products/${p.id}`, detail(p));
    const checklist = await screen.findByText('Before this product can be published');
    const box = checklist.closest('[role="status"]');
    expect(within(box).getByText(/Add at least one image/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
    await user.click(within(box).getAllByRole('button', { name: 'Fix' })[1]);
    expect(router.state.location.search).toBe('');
  });

  it('publishes a ready product; a server refusal lists the problems', async () => {
    const user = userEvent.setup();
    const p = product({ publishing: { ready: true, issues: [] } });
    let refuse = true;
    const { api } = renderAt(`/admin/products/${p.id}`, {
      ...detail(p),
      [`PATCH /admin/products/${p.id}`]: () =>
        refuse
          ? apiError(422, 'PRODUCT_NOT_PUBLISHABLE', 'This product cannot be active', [
              { path: 'categoryId', message: 'The category is inactive' },
            ])
          : apiResponse({ product: { ...p, status: 'active', updatedAt: 'x' } }),
    });
    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    expect(await screen.findByText(/The category is inactive/)).toBeInTheDocument();
    refuse = false;
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('Product published.')).toBeInTheDocument();
    expect(callsTo(api, `PATCH /admin/products/${p.id}`).at(-1).data).toEqual({ status: 'active' });
    // Active: Unpublish and Archive, no Delete.
    expect(await screen.findByRole('button', { name: 'Unpublish' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('archiving asks first; a draft can be deleted after confirmation', async () => {
    const user = userEvent.setup();
    const p = product();
    const { api, router } = renderAt(`/admin/products/${p.id}`, {
      ...detail(p),
      ...patchEcho(p),
      [`DELETE /admin/products/${p.id}`]: () => ({ status: 204, headers: {}, data: '' }),
      [LIST]: () => apiPage([], pageMeta(0)),
    });
    await user.click(await screen.findByRole('button', { name: 'Archive' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
    );
    expect(callsTo(api, `PATCH /admin/products/${p.id}`)).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete product' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/products'));
  });
});

describe('product details: editing', () => {
  it('saves only changed details; the type is locked while variants exist', async () => {
    const user = userEvent.setup();
    const p = product();
    const { api } = renderAt(`/admin/products/${p.id}`, { ...detail(p), ...patchEcho(p) });
    expect(await screen.findByRole('radio', { name: /With variants/ })).toBeDisabled();
    await user.type(screen.getByLabelText('Short description'), 'Soft and heavy');
    await user.click(screen.getByLabelText('Featured product'));
    await user.click(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() =>
      expect(callsTo(api, `PATCH /admin/products/${p.id}`)[0].data).toEqual({
        shortDescription: 'Soft and heavy',
        isFeatured: true,
      }),
    );
    expect(await screen.findByText('Product saved.')).toBeInTheDocument();
  });

  it('read-only staff see the product without controls', async () => {
    const p = product();
    renderAt(`/admin/products/${p.id}`, detail(p), staffWith([P.PRODUCT_READ]));
    expect(await screen.findByLabelText('Name')).toBeDisabled();
    expect(
      screen.getByText('Your role can view products but not change them.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save details' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
  });

  it('SEO tab saves title and description', async () => {
    const user = userEvent.setup();
    const p = product();
    const { api } = renderAt(`/admin/products/${p.id}?tab=seo`, { ...detail(p), ...patchEcho(p) });
    await user.type(await screen.findByLabelText('SEO title'), 'Organic cotton tee');
    await user.click(screen.getByRole('button', { name: 'Save SEO' }));
    await waitFor(() =>
      expect(callsTo(api, `PATCH /admin/products/${p.id}`)[0].data).toEqual({
        seo: { title: 'Organic cotton tee', description: '' },
      }),
    );
  });

  it('tabs follow the arrow keys and the URL', async () => {
    const user = userEvent.setup();
    const p = product();
    const { router } = renderAt(`/admin/products/${p.id}`, detail(p));
    const details = await screen.findByRole('tab', { name: 'Details' });
    expect(details).toHaveAttribute('aria-selected', 'true');
    details.focus();
    await user.keyboard('{ArrowRight}');
    const variants = screen.getByRole('tab', { name: /Pricing & SKU/ });
    expect(variants).toHaveFocus();
    expect(variants).toHaveAttribute('aria-selected', 'true');
    expect(router.state.location.search).toBe('?tab=variants');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName(/Pricing & SKU/);
  });
});

describe('variants', () => {
  const hoodie = variableProduct();
  const VARIANTS = `POST /admin/products/${hoodie.id}/variants`;

  it('adds a variant: option values, prices typed as money, opening stock', async () => {
    const user = userEvent.setup();
    const added = variant({ id: 'f10000000000000000000009', sku: 'H-M-BLUE' });
    const { api } = renderAt(`/admin/products/${hoodie.id}?tab=variants`, {
      ...detail(hoodie),
      [VARIANTS]: () =>
        apiResponse(
          {
            product: { ...hoodie, variants: [...hoodie.variants, added], updatedAt: 'x' },
            variant: added,
          },
          { status: 201 },
        ),
    });
    const table = await screen.findByRole('table', { name: 'Variants' });
    expect(within(table).getByText('Size: S · Color: Red')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add variant' }));
    const dialog = screen.getByRole('dialog', { name: 'Add variant' });
    await user.selectOptions(within(dialog).getByLabelText('Size'), 'M');
    await user.selectOptions(within(dialog).getByLabelText('Color'), 'Blue');
    await user.type(within(dialog).getByLabelText('SKU'), 'h-m-blue');
    await user.type(within(dialog).getByLabelText('Price (৳)'), '19.9');
    await user.type(within(dialog).getByLabelText('Compare-at price (৳)'), '25');
    await user.type(within(dialog).getByLabelText('Opening stock'), '7');
    await user.click(within(dialog).getByRole('button', { name: 'Add variant' }));
    await waitFor(() =>
      expect(callsTo(api, VARIANTS)[0].data).toEqual({
        sku: 'H-M-BLUE',
        optionValues: { Size: 'M', Color: 'Blue' },
        price: 1990,
        compareAtPrice: 2500,
        costPrice: null,
        lowStockThreshold: null,
        status: 'active',
        imageId: null,
        initialStock: 7,
      }),
    );
    expect(await screen.findByText('Variant H-M-BLUE added.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('checks prices before sending; server field errors land on the field', async () => {
    const user = userEvent.setup();
    const { api } = renderAt(`/admin/products/${hoodie.id}?tab=variants`, {
      ...detail(hoodie),
      [VARIANTS]: () =>
        apiError(409, 'DUPLICATE_RESOURCE', 'SKU taken', [
          { path: 'body.sku', message: 'This SKU is already used by another product' },
        ]),
    });
    await user.click(await screen.findByRole('button', { name: 'Add variant' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('SKU'), 'H-S-RED');
    await user.type(within(dialog).getByLabelText('Price (৳)'), '19.999');
    await user.type(within(dialog).getByLabelText('Compare-at price (৳)'), '5');
    await user.click(within(dialog).getByRole('button', { name: 'Add variant' }));
    expect(await within(dialog).findByText('Enter an amount')).toBeInTheDocument();
    expect(callsTo(api, VARIANTS)).toHaveLength(0);

    await user.clear(within(dialog).getByLabelText('Price (৳)'));
    await user.type(within(dialog).getByLabelText('Price (৳)'), '10');
    await user.click(within(dialog).getByRole('button', { name: 'Add variant' }));
    expect(
      await within(dialog).findByText('The compare-at price must be higher than the price'),
    ).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText('Compare-at price (৳)'));
    await user.selectOptions(within(dialog).getByLabelText('Size'), 'M');
    await user.selectOptions(within(dialog).getByLabelText('Color'), 'Blue');
    await user.click(within(dialog).getByRole('button', { name: 'Add variant' }));
    expect(await within(dialog).findByLabelText('SKU')).toHaveAccessibleDescription(
      'This SKU is already used by another product',
    );
  });

  it('opening stock is only offered to staff who can adjust inventory', async () => {
    const user = userEvent.setup();
    renderAt(
      `/admin/products/${hoodie.id}?tab=variants`,
      detail(hoodie),
      staffWith([P.PRODUCT_READ, P.PRODUCT_UPDATE]),
    );
    await user.click(await screen.findByRole('button', { name: 'Add variant' }));
    expect(screen.queryByLabelText('Opening stock')).not.toBeInTheDocument();
  });

  it('editing sends only what changed; stock cannot be edited here', async () => {
    const user = userEvent.setup();
    const target = hoodie.variants[1];
    const URL = `PATCH /admin/products/${hoodie.id}/variants/${target.id}`;
    const { api } = renderAt(`/admin/products/${hoodie.id}?tab=variants`, {
      ...detail(hoodie),
      [URL]: () => apiResponse({ product: { ...hoodie, updatedAt: 'y' }, variant: target }),
    });
    await user.click(await screen.findByRole('button', { name: `Edit ${target.sku}` }));
    const dialog = screen.getByRole('dialog', { name: `Edit variant ${target.sku}` });
    expect(within(dialog).getByLabelText('Price (৳)')).toHaveValue('92.00');
    expect(
      within(dialog).queryByLabelText(/stock/i, { selector: 'input[name="stock"]' }),
    ).toBeNull();
    await user.clear(within(dialog).getByLabelText('Price (৳)'));
    await user.type(within(dialog).getByLabelText('Price (৳)'), '95');
    await user.type(within(dialog).getByLabelText('Low-stock threshold'), '2');
    await user.click(within(dialog).getByRole('button', { name: 'Save variant' }));
    await waitFor(() =>
      expect(callsTo(api, URL)[0].data).toEqual({ price: 9500, lowStockThreshold: 2 }),
    );
  });

  it('removing a variant with stock shows the refusal in the dialog', async () => {
    const user = userEvent.setup();
    const target = hoodie.variants[1];
    renderAt(`/admin/products/${hoodie.id}?tab=variants`, {
      ...detail(hoodie),
      [`DELETE /admin/products/${hoodie.id}/variants/${target.id}`]: () =>
        apiError(409, 'VARIANT_HAS_STOCK', 'This variant still has 3 in stock.'),
    });
    await user.click(await screen.findByRole('button', { name: `Remove ${target.sku}` }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Remove variant' }));
    expect(
      await within(dialog).findByText('This variant still has 3 in stock.'),
    ).toBeInTheDocument();
  });

  it('a simple product with its variant offers no second variant', async () => {
    const p = product();
    renderAt(`/admin/products/${p.id}?tab=variants`, detail(p));
    await screen.findByRole('table', { name: 'Variants' });
    expect(screen.queryByRole('button', { name: /Add/ })).not.toBeInTheDocument();
  });

  it('options: saving sends the parsed lists; values still in use are explained', async () => {
    const user = userEvent.setup();
    const { api } = renderAt(`/admin/products/${hoodie.id}?tab=variants`, {
      ...detail(hoodie),
      [`PATCH /admin/products/${hoodie.id}`]: () =>
        apiError(409, 'OPTIONS_IN_USE', 'Some variants use option values this change removes.', [
          { path: 'body.options', message: 'H-S-RED: "S" is not a value of Size' },
        ]),
    });
    const values = await screen.findAllByLabelText('Values');
    await user.clear(values[0]);
    await user.type(values[0], 'M, L');
    await user.click(screen.getByRole('button', { name: 'Save options' }));
    await waitFor(() =>
      expect(callsTo(api, `PATCH /admin/products/${hoodie.id}`)[0].data).toEqual({
        options: [
          { name: 'Size', values: ['M', 'L'] },
          { name: 'Color', values: ['Red', 'Blue'] },
        ],
      }),
    );
    expect(await screen.findByText('H-S-RED: "S" is not a value of Size')).toBeInTheDocument();
  });

  it('a variant can use one of the product images', async () => {
    const user = userEvent.setup();
    const withImage = product({ images: [productImage()] });
    renderAt(`/admin/products/${withImage.id}?tab=variants`, detail(withImage));
    await user.click(
      await screen.findByRole('button', { name: `Edit ${withImage.variants[0].sku}` }),
    );
    expect(screen.getByLabelText('Image')).toHaveDisplayValue("Product's main image");
    expect(
      within(screen.getByLabelText('Image')).getByRole('option', { name: 'Image 1: White tee' }),
    ).toBeInTheDocument();
  });
});
