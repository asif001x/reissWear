import axios from 'axios';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { config } from '../lib/config.js';

/**
 * Shared HTTP client. Authentication is entirely cookie-based (ADR-013): the browser sends
 * the httpOnly access/refresh cookies itself (`withCredentials`), and no token is ever read
 * or stored by JavaScript. Expired sessions are refreshed by the RTK Query base query.
 */
export const apiClient = axios.create({
  baseURL: config.apiUrl,
  withCredentials: true,
  timeout: 15_000,
  headers: { Accept: 'application/json' },
});

/**
 * Converts an Axios error into the shape the UI uses everywhere.
 * @returns {{ status: number, code: string, message: string, details?: unknown, requestId?: string }}
 */
export function normalizeApiError(error) {
  const response = error?.response;
  if (response) {
    const body = response.data;
    return {
      status: response.status,
      code: body?.error?.code ?? 'HTTP_ERROR',
      message: body?.error?.message ?? 'The request failed. Please try again.',
      details: body?.error?.details,
      requestId: body?.requestId ?? response.headers?.['x-request-id'],
    };
  }
  return {
    status: 0,
    code: ERROR_CODES.NETWORK_ERROR,
    message:
      error?.code === 'ECONNABORTED'
        ? 'The server took too long to respond.'
        : 'Unable to reach the server. Check your connection and try again.',
  };
}
