import { baseApi } from '../../../api/baseApi.js';
import { cleanParams, toPage } from '../../../api/params.js';

/** Newsletter subscribers (read-only, `customer:read`). Newest first. */
export const adminNewsletterApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    listNewsletterSubscribers: build.query({
      query: (params) => ({ url: '/admin/newsletter/subscribers', params: cleanParams(params) }),
      transformResponse: toPage,
    }),
  }),
});

export const { useListNewsletterSubscribersQuery } = adminNewsletterApi;
