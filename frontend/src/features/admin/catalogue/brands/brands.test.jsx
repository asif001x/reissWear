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
import { pageMeta, sessionAs, signedInStaff, staffUser, staffWith } from '../../test/fixtures.js';
import { BRANDS, brand, brandsPage, imageFile, media } from '../test/fixtures.js';

const owner = staffUser();
const LIST = 'GET /admin/brands';

function renderAt(path, handlers = {}, user = owner) {
  const api = mockApi({ ...sessionAs(user), [LIST]: () => brandsPage(), ...handlers });
  return { api, ...renderRoute(path, { preloadedState: signedInStaff(user) }) };
}

describe('brands list', () => {
  it('shows brands with status, product count and website', async () => {
    renderAt('/admin/brands');
    const table = await screen.findByRole('table', { name: 'Brands' });
    const [, nordic, acme] = within(table).getAllByRole('row');
    expect(within(nordic).getByRole('link', { name: 'Nordic Wool' })).toHaveAttribute(
      'href',
      `/admin/brands/${BRANDS.nordic.id}`,
    );
    expect(within(nordic).getByRole('link', { name: 'nordic.example' })).toHaveAttribute(
      'rel',
      'noopener noreferrer nofollow',
    );
    expect(within(acme).getByText('Active')).toBeInTheDocument();
  });

  it('search, status and sort go to the URL and the API; pagination follows', async () => {
    const user = userEvent.setup();
    const { api, router } = renderAt('/admin/brands', {
      [LIST]: (config) => brandsPage([BRANDS.acme], pageMeta(41, { page: config.params.page })),
    });
    await screen.findByRole('table', { name: 'Brands' });
    await user.type(screen.getByRole('searchbox'), 'ac');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.selectOptions(screen.getByLabelText('Status'), 'inactive');
    await user.selectOptions(screen.getByLabelText('Sort by'), 'name');
    await waitFor(() =>
      expect(callsTo(api, LIST).at(-1).params).toEqual({
        page: 1,
        limit: 20,
        q: 'ac',
        status: 'inactive',
        sort: 'name',
      }),
    );
    expect(router.state.location.search).toBe('?q=ac&status=inactive&sort=name');
    await user.click(screen.getByRole('link', { name: /Next/ }));
    await waitFor(() => expect(callsTo(api, LIST).at(-1).params.page).toBe(2));
  });

  it('empty and filtered-empty states', async () => {
    renderAt('/admin/brands?status=inactive', { [LIST]: () => brandsPage([], pageMeta(0)) });
    expect(await screen.findByText('No brands match these filters')).toBeInTheDocument();
  });

  it('needs brand:read', async () => {
    const { api } = renderAt('/admin/brands', {}, staffWith([P.CATEGORY_READ]));
    expect(await screen.findByText("You don't have access")).toBeInTheDocument();
    expect(callsTo(api, LIST)).toHaveLength(0);
  });
});

describe('create brand', () => {
  it('validates the website, uploads a logo and creates the brand', async () => {
    const user = userEvent.setup();
    const created = brand({ id: 'e00000000000000000000009', name: 'Bolt' });
    const { api, router } = renderAt('/admin/brands/new', {
      'POST /admin/media': () => apiResponse({ media: media() }, { status: 201 }),
      'POST /admin/brands': () => apiResponse({ brand: created }, { status: 201 }),
      [`GET /admin/brands/${created.id}`]: () => apiResponse({ brand: created }),
    });
    await user.type(await screen.findByLabelText('Name'), 'Bolt');
    await user.type(screen.getByLabelText('Website'), 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: 'Create brand' }));
    expect(await screen.findByText(/Enter a full web address/)).toBeInTheDocument();
    expect(callsTo(api, 'POST /admin/brands')).toHaveLength(0);

    await user.clear(screen.getByLabelText('Website'));
    await user.type(screen.getByLabelText('Website'), 'https://bolt.example');
    await user.upload(screen.getByLabelText('Upload image'), imageFile('logo.webp', 'image/webp'));
    expect(await screen.findByAltText('Logo preview')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create brand' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/admin/brands/${created.id}`));
    expect(callsTo(api, 'POST /admin/brands')[0].data).toMatchObject({
      name: 'Bolt',
      website: 'https://bolt.example',
      logoId: media().id,
      status: 'active',
    });
  });

  it('a duplicate name is shown on the name field', async () => {
    const user = userEvent.setup();
    renderAt('/admin/brands/new', {
      'POST /admin/brands': () =>
        apiError(409, 'DUPLICATE_RESOURCE', 'A brand with this name already exists', [
          { path: 'body.name', message: 'A brand with this name already exists' },
        ]),
    });
    await user.type(await screen.findByLabelText('Name'), 'Acme');
    await user.click(screen.getByRole('button', { name: 'Create brand' }));
    expect(await screen.findByLabelText('Name')).toHaveAccessibleDescription(
      'A brand with this name already exists',
    );
  });
});

describe('brand details', () => {
  const nordic = BRANDS.nordic;
  const DETAIL = `GET /admin/brands/${nordic.id}`;

  it('removing the website and changing status sends only those fields', async () => {
    const user = userEvent.setup();
    const { api } = renderAt(`/admin/brands/${nordic.id}`, {
      [DETAIL]: () => apiResponse({ brand: nordic }),
      [`PATCH /admin/brands/${nordic.id}`]: (config) =>
        apiResponse({ brand: { ...nordic, ...config.data, updatedAt: 'later' } }),
    });
    await user.clear(await screen.findByLabelText('Website'));
    await user.selectOptions(screen.getByLabelText('Status'), 'inactive');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(callsTo(api, `PATCH /admin/brands/${nordic.id}`)[0].data).toEqual({
        website: null,
        status: 'inactive',
      }),
    );
    expect(await screen.findByText('Brand saved.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2' })).toHaveAttribute(
      'href',
      `/admin/products?brandId=${nordic.id}`,
    );
  });

  it('a brand in use cannot be deleted; an unused one can', async () => {
    const user = userEvent.setup();
    const { api, unmount } = renderAt(`/admin/brands/${nordic.id}`, {
      [DETAIL]: () => apiResponse({ brand: nordic }),
    });
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(
      within(screen.getByRole('alertdialog')).getByText(/2 products use this brand/),
    ).toBeInTheDocument();
    expect(callsTo(api, `DELETE /admin/brands/${nordic.id}`)).toHaveLength(0);
    unmount();
    api.mockRestore();

    const acme = BRANDS.acme;
    const second = renderAt(`/admin/brands/${acme.id}`, {
      [`GET /admin/brands/${acme.id}`]: () => apiResponse({ brand: acme }),
      [`DELETE /admin/brands/${acme.id}`]: () => ({ status: 204, headers: {}, data: '' }),
    });
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete brand' }));
    await waitFor(() => expect(second.router.state.location.pathname).toBe('/admin/brands'));
    expect(await screen.findByText('Brand "Acme" deleted.')).toBeInTheDocument();
  });

  it('editors without delete permission do not see Delete', async () => {
    renderAt(
      `/admin/brands/${nordic.id}`,
      { [DETAIL]: () => apiResponse({ brand: nordic }) },
      staffWith([P.BRAND_READ, P.BRAND_UPDATE]),
    );
    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    // No media:upload: the logo can be removed but not uploaded.
    expect(screen.getByText(/Your role cannot upload images/)).toBeInTheDocument();
  });
});
