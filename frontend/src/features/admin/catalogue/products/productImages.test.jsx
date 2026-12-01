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
import { sessionAs, signedInStaff, staffUser, staffWith } from '../../test/fixtures.js';
import { brandsPage, imageFile, product, productImage, treeResponse } from '../test/fixtures.js';

const owner = staffUser();
const first = productImage();
const second = productImage({
  id: 'f20000000000000000000002',
  alt: 'Back',
  url: 'https://cdn.test.example/public/b.webp',
});
const withImages = product({ images: [first, second] });
const BASE = `/admin/products/${withImages.id}/images`;

const cards = async () =>
  within(await screen.findByRole('list', { name: 'Product images' })).getAllByRole('listitem');

function renderGallery(p = withImages, handlers = {}, user = owner) {
  const api = mockApi({
    ...sessionAs(user),
    'GET /admin/categories/tree': treeResponse,
    'GET /admin/brands': () => brandsPage(),
    [`GET /admin/products/${p.id}`]: () => apiResponse({ product: p }),
    ...handlers,
  });
  return {
    api,
    ...renderRoute(`/admin/products/${p.id}?tab=images`, { preloadedState: signedInStaff(user) }),
  };
}

describe('product image gallery', () => {
  it('shows the images in order with the primary one marked', async () => {
    renderGallery();
    const [one, two] = await cards();
    expect(within(one).getByText('Primary')).toBeInTheDocument();
    expect(within(one).getByAltText('White tee')).toHaveAttribute('src', first.url);
    expect(within(two).queryByText('Primary')).not.toBeInTheDocument();
    expect(screen.getByText(/2 of 10 images/)).toBeInTheDocument();
  });

  it('uploads an image; the gallery updates from the response without refetching', async () => {
    const user = userEvent.setup();
    const added = productImage({ id: 'f20000000000000000000003', alt: '' });
    const after = { ...withImages, images: [first, second, added], updatedAt: 'x' };
    const { api } = renderGallery(withImages, {
      [`POST ${BASE}`]: () => apiResponse({ product: after, image: added }, { status: 201 }),
    });
    await cards();
    await user.upload(screen.getByLabelText('Upload image'), imageFile('front.jpg', 'image/jpeg'));
    expect(await screen.findByText('Image uploaded.')).toBeInTheDocument();
    const upload = callsTo(api, `POST ${BASE}`)[0];
    expect(upload.data.get('file').name).toBe('front.jpg');
    expect(await cards()).toHaveLength(3);
    expect(callsTo(api, `GET /admin/products/${withImages.id}`)).toHaveLength(1);
  });

  it('refuses unsupported files in the browser and shows server refusals', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { api } = renderGallery(withImages, {
      [`POST ${BASE}`]: () => apiError(400, 'INVALID_IMAGE', 'This file is not a readable image'),
    });
    await cards();
    await user.upload(screen.getByLabelText('Upload image'), imageFile('x.gif', 'image/gif'));
    expect(screen.getByRole('alert')).toHaveTextContent('Use a JPEG, PNG, WebP or AVIF image.');
    expect(callsTo(api, `POST ${BASE}`)).toHaveLength(0);
    await user.upload(screen.getByLabelText('Upload image'), imageFile());
    expect(await screen.findByText('This file is not a readable image')).toBeInTheDocument();
  });

  it('"Make primary" moves the image first; arrows reorder', async () => {
    const user = userEvent.setup();
    const { api } = renderGallery(withImages, {
      [`PATCH ${BASE}/order`]: (config) =>
        apiResponse({
          product: {
            ...withImages,
            images: config.data.imageIds.map((id) => (id === first.id ? first : second)),
            updatedAt: 'y',
          },
        }),
    });
    await user.click(await screen.findByRole('button', { name: 'Make image 2 the primary image' }));
    await waitFor(() =>
      expect(callsTo(api, `PATCH ${BASE}/order`)[0].data).toEqual({
        imageIds: [second.id, first.id],
      }),
    );
    expect(await screen.findByText('Primary image changed.')).toBeInTheDocument();
    await waitFor(async () =>
      expect(within((await cards())[0]).getByAltText('Back')).toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Move image 1 earlier' })).toBeDisabled();
  });

  it('saves alt text and removes an image after confirmation', async () => {
    const user = userEvent.setup();
    const { api } = renderGallery(withImages, {
      [`PATCH ${BASE}/${second.id}`]: () =>
        apiResponse({ product: { ...withImages, updatedAt: 'z' } }),
      [`DELETE ${BASE}/${second.id}`]: () =>
        apiResponse({ product: { ...withImages, images: [first], updatedAt: 'w' } }),
    });
    const alt = await screen.findByLabelText('Alt text for image 2');
    await user.clear(alt);
    await user.type(alt, 'Back view');
    await user.click(within(alt.closest('form')).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(callsTo(api, `PATCH ${BASE}/${second.id}`)[0].data).toEqual({ alt: 'Back view' }),
    );

    await user.click(screen.getByRole('button', { name: 'Remove image 2' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove image' }),
    );
    expect(await screen.findByText('Image removed.')).toBeInTheDocument();
    expect(await cards()).toHaveLength(1);
  });

  it('without media:upload there is no upload; read-only staff see no controls', async () => {
    const { unmount, api } = renderGallery(
      withImages,
      {},
      staffWith([P.PRODUCT_READ, P.PRODUCT_UPDATE]),
    );
    expect(await screen.findByText(/Your role cannot upload images/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Upload image/ })).toBeDisabled();
    unmount();
    api.mockRestore();
    renderGallery(withImages, {}, staffWith([P.PRODUCT_READ]));
    await cards();
    expect(
      screen.queryByRole('button', { name: /Upload image|Remove image|Make image/ }),
    ).toBeNull();
  });
});
