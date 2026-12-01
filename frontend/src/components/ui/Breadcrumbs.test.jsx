import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Breadcrumbs from './Breadcrumbs.jsx';

afterEach(() => vi.restoreAllMocks());

describe('Breadcrumbs', () => {
  it('renders repeated labels (a "Home" category under the "Home" root) without key clashes', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <MemoryRouter>
        <Breadcrumbs
          items={[
            { label: 'Home', to: '/' },
            { label: 'Home', to: '/c/home' },
            { label: 'Linen throw' },
          ]}
        />
      </MemoryRouter>,
    );

    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    const links = within(trail).getAllByRole('link', { name: 'Home' });
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/', '/c/home']);
    expect(within(trail).getByText('Linen throw')).toHaveAttribute('aria-current', 'page');
    const keyWarnings = consoleError.mock.calls.filter((args) =>
      args.some((a) => typeof a === 'string' && /same key/i.test(a)),
    );
    expect(keyWarnings).toEqual([]);
  });
});
