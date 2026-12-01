import { describe, expect, it } from 'vitest';
import { apiClient, normalizeApiError } from './axios.js';

describe('apiClient', () => {
  it('uses the configured base URL and sends credentials', () => {
    expect(apiClient.defaults.baseURL).toBe('/api/v1');
    expect(apiClient.defaults.withCredentials).toBe(true);
  });

  it('never handles tokens itself: auth is httpOnly cookies only (ADR-013)', () => {
    expect(apiClient.interceptors.request.handlers.filter(Boolean)).toHaveLength(0);
    expect(apiClient.defaults.headers.common?.Authorization).toBeUndefined();
  });
});

describe('normalizeApiError', () => {
  it('maps API error envelopes', () => {
    const error = {
      response: {
        status: 400,
        headers: {},
        data: {
          success: false,
          error: { code: 'VALIDATION_ERROR', message: 'Invalid request', details: [{ path: 'a' }] },
          requestId: 'r1',
        },
      },
    };
    expect(normalizeApiError(error)).toEqual({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Invalid request',
      details: [{ path: 'a' }],
      requestId: 'r1',
    });
  });

  it('handles non-envelope responses and network failures', () => {
    expect(
      normalizeApiError({ response: { status: 502, headers: {}, data: '<html>' } }),
    ).toMatchObject({
      status: 502,
      code: 'HTTP_ERROR',
    });
    expect(normalizeApiError({ code: 'ERR_NETWORK' })).toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
    expect(normalizeApiError({ code: 'ECONNABORTED' }).message).toMatch(/too long/);
  });
});
