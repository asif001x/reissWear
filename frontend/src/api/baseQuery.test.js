import { describe, expect, it } from 'vitest';
import { createStore } from '../app/store.js';
import { apiError, apiResponse, callsTo, mockApi } from '../test/renderRoute.jsx';
import { baseQueryWithReauth, refreshSession } from './baseQuery.js';

const user = { id: 'c1', name: 'Ada', email: 'ada@example.com', accountType: 'customer' };

const run = (store, args) =>
  baseQueryWithReauth(args, { getState: store.getState, dispatch: store.dispatch }, {});

describe('baseQueryWithReauth', () => {
  it('refreshes once for concurrent 401s, then retries each request', async () => {
    let refreshed = false;
    const api = mockApi({
      'GET /account/profile': () =>
        refreshed ? apiResponse({ user }) : apiError(401, 'TOKEN_EXPIRED', 'expired'),
      'POST /auth/refresh': async () => {
        await new Promise((r) => setTimeout(r, 10));
        refreshed = true;
        return apiResponse({ user });
      },
    });
    const store = createStore({ auth: { status: 'authenticated', user } });

    const results = await Promise.all([
      run(store, { url: '/account/profile' }),
      run(store, { url: '/account/profile' }),
      run(store, { url: '/account/profile' }),
    ]);
    expect(results.every((r) => r.data?.user?.id === 'c1')).toBe(true);
    expect(callsTo(api, 'POST /auth/refresh')).toHaveLength(1);
    expect(callsTo(api, 'GET /account/profile')).toHaveLength(6);
    expect(store.getState().auth).toEqual({ status: 'authenticated', user });
  });

  it('ends the session when refresh fails, and does not retry', async () => {
    const api = mockApi({
      'GET /account/profile': () => apiError(401, 'TOKEN_EXPIRED', 'expired'),
    });
    const store = createStore({ auth: { status: 'authenticated', user } });
    const result = await run(store, { url: '/account/profile' });
    expect(result.error.code).toBe('TOKEN_EXPIRED');
    expect(store.getState().auth).toEqual({ status: 'anonymous', user: null });
    expect(callsTo(api, 'GET /account/profile')).toHaveLength(1);
  });

  it('never refreshes once anonymous (no refresh loops)', async () => {
    const api = mockApi();
    const store = createStore({ auth: { status: 'anonymous', user: null } });
    await run(store, { url: '/auth/me' });
    await run(store, { url: '/auth/me' });
    expect(callsTo(api, 'POST /auth/refresh')).toHaveLength(0);
  });

  it('does not treat wrong credentials or other errors as an expired session', async () => {
    const api = mockApi({
      'POST /auth/login': () => apiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password'),
      'GET /account/addresses': () => apiError(403, 'FORBIDDEN', 'no'),
    });
    const store = createStore({ auth: { status: 'unknown', user: null } });
    await run(store, { url: '/auth/login', method: 'POST' });
    await run(store, { url: '/account/addresses' });
    expect(callsTo(api, 'POST /auth/refresh')).toHaveLength(0);
  });

  it.each([
    ['429', () => apiError(429, 'RATE_LIMITED', 'Too many requests')],
    ['500', () => apiError(500, 'INTERNAL_ERROR', 'Something went wrong')],
    [
      'a network failure',
      () => {
        throw new Error('Network Error');
      },
    ],
  ])('keeps the session when refresh fails temporarily (%s)', async (label, failure) => {
    const api = mockApi({
      'GET /account/profile': () => apiError(401, 'TOKEN_EXPIRED', 'expired'),
      'POST /auth/refresh': failure,
    });
    const store = createStore({ auth: { status: 'authenticated', user } });
    const result = await run(store, { url: '/account/profile' });
    expect(result.error.code).not.toBe('TOKEN_EXPIRED'); // the refresh failure is surfaced
    expect(store.getState().auth).toEqual({ status: 'authenticated', user });
    expect(callsTo(api, 'POST /auth/refresh')).toHaveLength(1);
    expect(callsTo(api, 'GET /account/profile')).toHaveLength(1); // no retry loop
  });

  it('never refreshes on the session bootstrap endpoint itself', async () => {
    const api = mockApi({
      'GET /auth/session': () => apiError(401, 'UNAUTHENTICATED', 'unexpected'),
    });
    const store = createStore({ auth: { status: 'unknown', user: null } });
    await run(store, { url: '/auth/session' });
    expect(callsTo(api, 'POST /auth/refresh')).toHaveLength(0);
  });

  it('shares one refresh between the session bootstrap and concurrent 401s', async () => {
    let refreshed = false;
    const api = mockApi({
      'GET /account/profile': () =>
        refreshed ? apiResponse({ user }) : apiError(401, 'TOKEN_EXPIRED', 'expired'),
      'POST /auth/refresh': async () => {
        await new Promise((r) => setTimeout(r, 10));
        refreshed = true;
        return apiResponse({ user });
      },
    });
    const store = createStore({ auth: { status: 'unknown', user: null } });
    const [bootstrap, request] = await Promise.all([
      refreshSession(),
      run(store, { url: '/account/profile' }),
    ]);
    expect(bootstrap.data.user.id).toBe('c1');
    expect(request.data.user.id).toBe('c1');
    expect(callsTo(api, 'POST /auth/refresh')).toHaveLength(1);
  });
});
