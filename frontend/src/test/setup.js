import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// Pages are lazy route modules: under a full parallel run (`npm run check`) the first import of
// a page can take longer than Testing Library's 1 s default for `findBy*` / `waitFor`.
configure({ asyncUtilTimeout: 4000 });

// jsdom does not implement scrolling; the layouts reset the scroll on navigation (ScrollRestoration).
window.scrollTo = () => {};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
