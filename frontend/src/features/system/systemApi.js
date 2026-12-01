import { baseApi } from '../../api/baseApi.js';

export const systemApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    // GET /api/v1 — confirms the frontend can reach the versioned API.
    getApiInfo: build.query({ query: () => ({ url: '/' }) }),
  }),
});

export const { useGetApiInfoQuery } = systemApi;
