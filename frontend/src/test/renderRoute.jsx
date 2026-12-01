import { render } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { vi } from 'vitest';
import { apiClient } from '../api/axios.js';
import AppProviders from '../app/AppProviders.jsx';
import { routes } from '../app/routes.jsx';
import { createStore } from '../app/store.js';

/** A successful API response as Axios resolves it. */
export const apiResponse = (data, { status = 200, message } = {}) => ({
  status,
  headers: {},
  data: { success: true, data, ...(message && { message }) },
});

/** A failed API response as Axios rejects with it. */
export const apiError = (status, code, message = 'Request failed', details) => ({
  response: {
    status,
    headers: {},
    data: { success: false, error: { code, message, details }, requestId: 'req-test' },
  },
});

export const API_INFO_RESPONSE = apiResponse({ name: 'shop-api', version: 'v1' });

const DEFAULT_HANDLERS = {
  'GET /': () => API_INFO_RESPONSE,
  'GET /auth/session': () => apiResponse({ user: null, canRefresh: false }),
  'POST /auth/refresh': () => apiError(401, 'UNAUTHENTICATED', 'Authentication required'),
};

/** GET /auth/session as the API answers it: a signed-in user, or anonymous. */
export const sessionResponse = (user, { canRefresh = false } = {}) =>
  apiResponse({ user: user ?? null, canRefresh: !user && canRefresh });

/**
 * Mocks the API at the Axios boundary (CONVENTIONS.md §4). `handlers` map "METHOD /url" to a
 * function returning apiResponse(...) or apiError(...); unknown routes answer 404.
 * @param {Record<string, (config: object) => object>} handlers
 */
export function mockApi(handlers = {}) {
  const all = { ...DEFAULT_HANDLERS, ...handlers };
  return vi.spyOn(apiClient, 'request').mockImplementation(async (config) => {
    const key = `${(config.method ?? 'GET').toUpperCase()} ${config.url}`;
    const result = all[key]
      ? await all[key](config)
      : apiError(404, 'ROUTE_NOT_FOUND', `No mock for ${key}`);
    if (result?.response) throw result;
    return result;
  });
}

/** Requests the mock received for "METHOD /url", with parsed bodies. */
export const callsTo = (spy, key) =>
  spy.mock.calls
    .map(([config]) => config)
    .filter((config) => `${(config.method ?? 'GET').toUpperCase()} ${config.url}` === key);

/**
 * Renders the real route tree at `path` with an isolated store. Unless the test mocked the
 * API itself, the session endpoint answers as the preloaded user (or anonymous).
 */
export function renderRoute(path, { preloadedState, state } = {}) {
  if (!vi.isMockFunction(apiClient.request)) {
    const user = preloadedState?.auth?.user;
    mockApi(user ? { 'GET /auth/session': () => sessionResponse(user) } : {});
  }
  const store = createStore(preloadedState);
  const router = createMemoryRouter(routes, {
    initialEntries: [state ? { pathname: path, state } : path],
  });
  const utils = render(
    <AppProviders store={store}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { ...utils, store, router };
}

// Test fixtures only. In the app, auth state is set exclusively from real /auth responses.
export const customerUser = (overrides = {}) => ({
  id: 'c1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  phone: null,
  accountType: 'customer',
  emailVerified: true,
  marketingOptIn: false,
  createdAt: '2026-11-01T00:00:00.000Z',
  ...overrides,
});

export const signedInAs = (user) => ({ auth: { status: 'authenticated', user } });

export const staffState = (overrides = {}) =>
  signedInAs({
    id: 'u1',
    email: 'staff@example.com',
    accountType: 'staff',
    role: 'support',
    permissions: ['dashboard:read'],
    ...overrides,
  });
