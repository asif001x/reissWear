import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ShopImage from './ShopImage.jsx';

// The build flag (VITE_IMAGE_OPTIMIZER) and the public setting, controlled per test.
const state = vi.hoisted(() => ({ optimizer: 'vercel', setting: { enabled: true, quality: 75 } }));
vi.mock('../../lib/config.js', () => ({
  config: {
    get imageOptimizer() {
      return state.optimizer;
    },
  },
}));
vi.mock('../../features/store/storeIdentity.js', () => ({
  useImageOptimization: () => state.setting,
}));

const URL_ = 'https://bucket.example/public/tee.webp';
const encoded = encodeURIComponent(URL_);

beforeEach(() => {
  state.optimizer = 'vercel';
  state.setting = { enabled: true, quality: 75 };
});

describe('ShopImage', () => {
  it('asks Vercel for the sizes it is shown at when optimisation is on', () => {
    render(<ShopImage src={URL_} sizes="96px" maxWidth={256} alt="Tee" />);
    const img = screen.getByRole('img', { name: 'Tee' });
    expect(img).toHaveAttribute('src', `/_vercel/image?url=${encoded}&w=256&q=75`);
    expect(img).toHaveAttribute('srcset', expect.stringContaining(`&w=96&q=75 96w`));
    expect(img).toHaveAttribute('sizes', '96px');
  });

  it('falls back to the original image if the optimiser fails', () => {
    render(<ShopImage src={URL_} sizes="96px" alt="Tee" />);
    const img = screen.getByRole('img', { name: 'Tee' });
    fireEvent.error(img);
    expect(screen.getByRole('img', { name: 'Tee' })).toHaveAttribute('src', URL_);
    expect(screen.getByRole('img', { name: 'Tee' })).not.toHaveAttribute('srcset');
  });

  it('shows the original when the setting is off or the build has no optimiser', () => {
    state.setting = { enabled: false, quality: 75 };
    const { unmount } = render(<ShopImage src={URL_} sizes="96px" alt="Tee" />);
    expect(screen.getByRole('img')).toHaveAttribute('src', URL_);
    unmount();
    state.setting = { enabled: true, quality: 75 };
    state.optimizer = null;
    render(<ShopImage src={URL_} sizes="96px" alt="Tee" />);
    expect(screen.getByRole('img')).toHaveAttribute('src', URL_);
  });

  it('leaves an image that brings its own srcSet alone (the built-in photos)', () => {
    render(<ShopImage src={URL_} srcSet={`${URL_} 800w`} sizes="100vw" alt="Built-in" />);
    const img = screen.getByRole('img');
    expect(img).toHaveAttribute('src', URL_);
    expect(img).toHaveAttribute('srcset', `${URL_} 800w`);
  });
});
