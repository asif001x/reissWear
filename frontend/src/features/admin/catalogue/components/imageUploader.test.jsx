import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Provider } from 'react-redux';
import { describe, expect, it } from 'vitest';
import { createStore } from '../../../../app/store.js';
import {
  apiError,
  apiResponse,
  callsTo,
  mockApi,
  signedInAs,
} from '../../../../test/renderRoute.jsx';
import { staffUser } from '../../test/fixtures.js';
import { imageFile, media } from '../test/fixtures.js';
import { imageFileProblem } from '../catalogueLabels.js';
import ImageUploader from './ImageUploader.jsx';

function Harness({ initial = null }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <ImageUploader label="Logo" value={value} onChange={setValue} />
      <output>{value ? value.mediaId : 'none'}</output>
    </>
  );
}

const renderUploader = (props) =>
  render(
    <Provider store={createStore(signedInAs(staffUser()))}>
      <Harness {...props} />
    </Provider>,
  );

describe('ImageUploader', () => {
  it('refuses unsupported types and oversized files before uploading', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const api = mockApi();
    renderUploader();
    await user.upload(
      screen.getByLabelText('Upload image'),
      imageFile('vector.svg', 'image/svg+xml'),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Use a JPEG, PNG, WebP or AVIF image.',
    );
    await user.upload(
      screen.getByLabelText('Upload image'),
      imageFile('big.png', 'image/png', 5 * 1024 * 1024 + 1),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Images can be at most 5 MB.');
    expect(callsTo(api, 'POST /admin/media')).toHaveLength(0);
  });

  it('uploads, previews, replaces and removes', async () => {
    const user = userEvent.setup();
    let n = 0;
    const api = mockApi({
      'POST /admin/media': () => {
        n += 1;
        return apiResponse(
          { media: media({ id: `a1000000000000000000000${n}` }) },
          { status: 201 },
        );
      },
    });
    renderUploader();
    expect(screen.getByText('No image')).toBeInTheDocument();
    await user.upload(screen.getByLabelText('Upload image'), imageFile());
    expect(await screen.findByAltText('Logo preview')).toBeInTheDocument();
    expect(screen.getByText('a10000000000000000000001')).toBeInTheDocument();

    await user.upload(
      screen.getByLabelText('Replace image'),
      imageFile('second.jpg', 'image/jpeg'),
    );
    expect(await screen.findByText('a10000000000000000000002')).toBeInTheDocument();
    expect(callsTo(api, 'POST /admin/media')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByText('none')).toBeInTheDocument();
  });

  it('shows the server refusal (content check) and keeps the previous value', async () => {
    const user = userEvent.setup();
    mockApi({
      'POST /admin/media': () =>
        apiError(400, 'INVALID_IMAGE', 'This file is not a readable image'),
    });
    renderUploader({
      initial: {
        mediaId: 'a10000000000000000000007',
        url: 'https://cdn.test.example/public/x.webp',
      },
    });
    await user.upload(screen.getByLabelText('Replace image'), imageFile());
    expect(await screen.findByRole('alert')).toHaveTextContent('This file is not a readable image');
    expect(screen.getByText('a10000000000000000000007')).toBeInTheDocument();
  });

  it('imageFileProblem mirrors the server allowlist', () => {
    expect(imageFileProblem(imageFile('a.avif', 'image/avif'))).toBeNull();
    expect(imageFileProblem(imageFile('a.gif', 'image/gif'))).toMatch(/JPEG, PNG, WebP or AVIF/);
    expect(imageFileProblem(null)).toBe('Choose an image.');
  });
});
