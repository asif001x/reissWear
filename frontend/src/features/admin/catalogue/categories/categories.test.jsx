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
import {
  CATEGORIES,
  categoriesPage,
  category,
  imageFile,
  media,
  treeResponse,
} from '../test/fixtures.js';

const owner = staffUser();
const TREE = 'GET /admin/categories/tree';
const LIST = 'GET /admin/categories';

function renderAt(path, handlers = {}, user = owner) {
  const api = mockApi({ ...sessionAs(user), [TREE]: treeResponse, ...handlers });
  return { api, ...renderRoute(path, { preloadedState: signedInStaff(user) }) };
}

describe('categories page: hierarchy', () => {
  it('shows the tree with counts and statuses', async () => {
    renderAt('/admin/categories');
    const tree = await screen.findByRole('navigation', { name: 'Category hierarchy' });
    expect(
      within(tree)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Clothing', 'Tops', 'Bottoms', 'Shoes']);
    expect(within(tree).getByText('3 products · 2 subcategories')).toBeInTheDocument();
    expect(within(tree).getByText('Inactive')).toBeInTheDocument();
  });

  it('moving a category sends the full new order of its siblings', async () => {
    const user = userEvent.setup();
    const { api } = renderAt('/admin/categories', {
      'PATCH /admin/categories/reorder': () =>
        apiResponse({ categories: [CATEGORIES.bottoms, CATEGORIES.tops] }),
    });
    await user.click(await screen.findByRole('button', { name: 'Move Tops down' }));
    await waitFor(() =>
      expect(callsTo(api, 'PATCH /admin/categories/reorder')[0].data).toEqual({
        parentId: CATEGORIES.clothing.id,
        categoryIds: [CATEGORIES.bottoms.id, CATEGORIES.tops.id],
      }),
    );
    expect(await screen.findByText('Order saved.')).toBeInTheDocument();
    // First and last siblings cannot move further.
    expect(screen.getByRole('button', { name: 'Move Tops up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Shoes down' })).toBeDisabled();
  });

  it('read-only staff see no reorder controls and no "New category"', async () => {
    renderAt('/admin/categories', {}, staffWith([P.CATEGORY_READ]));
    await screen.findByRole('navigation', { name: 'Category hierarchy' });
    expect(screen.queryByRole('button', { name: /Move/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New category' })).not.toBeInTheDocument();
  });

  it('empty and error states', async () => {
    const user = userEvent.setup();
    let fail = true;
    renderAt('/admin/categories', {
      [TREE]: () =>
        fail ? apiError(500, 'INTERNAL_ERROR', 'Boom') : apiResponse({ tree: [], total: 0 }),
    });
    expect(await screen.findByText('Could not load categories')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No categories yet')).toBeInTheDocument();
  });
});

describe('categories page: list', () => {
  it('filters and paginates through the URL and the API query', async () => {
    const user = userEvent.setup();
    const { api, router } = renderAt('/admin/categories?view=list', {
      [LIST]: (config) =>
        config.params.q === 'none'
          ? categoriesPage([], pageMeta(0))
          : categoriesPage([CATEGORIES.tops], pageMeta(45, { page: config.params.page })),
    });
    const table = await screen.findByRole('table', { name: 'Categories' });
    expect(within(table).getByText('Clothing')).toBeInTheDocument(); // the path column
    expect(callsTo(api, LIST)[0].params).toEqual({ page: 1, limit: 20 });

    await user.selectOptions(screen.getByLabelText('Status'), 'inactive');
    await waitFor(() => expect(router.state.location.search).toContain('status=inactive'));
    expect(callsTo(api, LIST).at(-1).params).toMatchObject({ status: 'inactive' });

    await user.click(screen.getByRole('link', { name: /Next/ }));
    await waitFor(() => expect(callsTo(api, LIST).at(-1).params.page).toBe(2));
    expect(router.state.location.search).toContain('view=list');

    await user.type(screen.getByRole('searchbox'), 'none');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('No categories match these filters')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(router.state.location.search).toBe('?view=list'));
  });
});

describe('create category', () => {
  it('validates with the shared schema before sending anything', async () => {
    const user = userEvent.setup();
    const { api } = renderAt('/admin/categories/new');
    await user.type(await screen.findByLabelText('Name'), 'A');
    await user.type(screen.getByLabelText('Slug'), 'Bad Slug');
    await user.click(screen.getByRole('button', { name: 'Create category' }));
    expect(await screen.findByText('Name must be at least 2 characters')).toBeInTheDocument();
    expect(
      screen.getByText(/Use lowercase letters, numbers and single hyphens/),
    ).toBeInTheDocument();
    expect(callsTo(api, 'POST /admin/categories')).toHaveLength(0);
  });

  it('creates under the chosen parent, with an uploaded image, then opens it', async () => {
    const user = userEvent.setup();
    const created = category({ id: 'd00000000000000000000009', name: 'Knitwear' });
    const { api, router } = renderAt('/admin/categories/new', {
      'POST /admin/media': () => apiResponse({ media: media() }, { status: 201 }),
      'POST /admin/categories': () => apiResponse({ category: created }, { status: 201 }),
      [`GET /admin/categories/${created.id}`]: () => apiResponse({ category: created }),
    });
    await user.type(await screen.findByLabelText('Name'), 'Knitwear');
    await waitFor(() => expect(screen.getByLabelText('Parent category')).toBeEnabled());
    await user.selectOptions(screen.getByLabelText('Parent category'), CATEGORIES.clothing.id);
    await user.upload(screen.getByLabelText('Upload image'), imageFile());
    expect(await screen.findByAltText('Category image preview')).toHaveAttribute(
      'src',
      media().url,
    );
    const upload = callsTo(api, 'POST /admin/media')[0];
    expect(upload.data).toBeInstanceOf(FormData);
    expect(upload.data.get('file').name).toBe('photo.png');

    await user.type(screen.getByLabelText('SEO title'), 'Warm knits');
    await user.click(screen.getByRole('button', { name: 'Create category' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/admin/categories/${created.id}`),
    );
    expect(callsTo(api, 'POST /admin/categories')[0].data).toEqual({
      name: 'Knitwear',
      description: '',
      parentId: CATEGORIES.clothing.id,
      imageId: media().id,
      status: 'active',
      seo: { title: 'Warm knits', description: '' },
    });
  });

  it('starts below the parent given in the URL', async () => {
    renderAt(`/admin/categories/new?parentId=${CATEGORIES.clothing.id}`);
    await waitFor(() =>
      expect(screen.getByLabelText('Parent category')).toHaveValue(CATEGORIES.clothing.id),
    );
  });

  it('shows a taken slug next to the slug field', async () => {
    const user = userEvent.setup();
    renderAt('/admin/categories/new', {
      'POST /admin/categories': () =>
        apiError(409, 'DUPLICATE_RESOURCE', 'This slug is already used by another category', [
          { path: 'body.slug', message: 'This slug is already used by another category' },
        ]),
    });
    await user.type(await screen.findByLabelText('Name'), 'Clothing');
    await user.click(screen.getByRole('button', { name: 'Create category' }));
    expect(await screen.findByLabelText('Slug')).toHaveAccessibleDescription(
      'This slug is already used by another category',
    );
  });

  it('is refused without category:create', async () => {
    renderAt('/admin/categories/new', {}, staffWith([P.CATEGORY_READ]));
    expect(await screen.findByText("You don't have access")).toBeInTheDocument();
  });
});

describe('category details', () => {
  const tops = CATEGORIES.tops;
  const DETAIL = `GET /admin/categories/${tops.id}`;

  it('saves only the fields that changed', async () => {
    const user = userEvent.setup();
    const { api } = renderAt(`/admin/categories/${tops.id}`, {
      [DETAIL]: () => apiResponse({ category: tops }),
      [`PATCH /admin/categories/${tops.id}`]: (config) =>
        apiResponse({ category: { ...tops, ...config.data, updatedAt: 'later' } }),
    });
    const name = await screen.findByLabelText('Name');
    expect(screen.getByRole('link', { name: 'Clothing' })).toHaveAttribute(
      'href',
      `/admin/categories/${CATEGORIES.clothing.id}`,
    );
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Nothing to save: no changes.')).toBeInTheDocument();

    await user.clear(name);
    await user.type(name, 'Tops & Tees');
    await user.selectOptions(screen.getByLabelText('Status'), 'inactive');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(callsTo(api, `PATCH /admin/categories/${tops.id}`)[0].data).toEqual({
        name: 'Tops & Tees',
        status: 'inactive',
      }),
    );
    expect(await screen.findByText('Category saved.')).toBeInTheDocument();
  });

  it('a category cannot be its own parent: it and its subtree are not offered', async () => {
    renderAt(`/admin/categories/${CATEGORIES.clothing.id}`, {
      [`GET /admin/categories/${CATEGORIES.clothing.id}`]: () =>
        apiResponse({ category: CATEGORIES.clothing }),
    });
    const select = await screen.findByLabelText('Parent category');
    await waitFor(() => expect(select).toBeEnabled());
    const options = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent.trim());
    expect(options).toEqual(['None (top level)', 'Shoes (inactive)']);
  });

  it('explains why a category with products cannot be deleted, without calling the API', async () => {
    const user = userEvent.setup();
    const { api } = renderAt(`/admin/categories/${tops.id}`, {
      [DETAIL]: () => apiResponse({ category: tops }),
    });
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(/2 products use this category/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'OK' }));
    expect(callsTo(api, `DELETE /admin/categories/${tops.id}`)).toHaveLength(0);
  });

  it('deletes an empty category after confirmation; a server refusal stays in the dialog', async () => {
    const user = userEvent.setup();
    const empty = { ...tops, productCount: 0 };
    let refuse = true;
    const { router } = renderAt(`/admin/categories/${tops.id}`, {
      [DETAIL]: () => apiResponse({ category: empty }),
      [`DELETE /admin/categories/${tops.id}`]: () =>
        refuse
          ? apiError(409, 'CATEGORY_IN_USE', '1 product use this category.')
          : { status: 204, headers: {}, data: '' },
    });
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }));
    expect(await within(dialog).findByText('1 product use this category.')).toBeInTheDocument();
    refuse = false;
    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/categories'));
  });

  it('read-only staff see the values without edit or delete controls', async () => {
    renderAt(
      `/admin/categories/${tops.id}`,
      { [DETAIL]: () => apiResponse({ category: tops }) },
      staffWith([P.CATEGORY_READ]),
    );
    expect(await screen.findByLabelText('Name')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(
      screen.getByText('Your role can view categories but not change them.'),
    ).toBeInTheDocument();
  });

  it('unknown category: not-found state', async () => {
    renderAt(`/admin/categories/${tops.id}`, {
      [DETAIL]: () => apiError(404, 'CATEGORY_NOT_FOUND', 'Category not found'),
    });
    expect(await screen.findByText('Category not found')).toBeInTheDocument();
  });
});
