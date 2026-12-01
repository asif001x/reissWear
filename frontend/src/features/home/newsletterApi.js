import { baseApi } from '../../api/baseApi.js';

/** Newsletter sign-up from the home page (POST /newsletter/subscribers, public). */
export const newsletterApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    subscribeToNewsletter: build.mutation({
      query: (data) => ({ url: '/newsletter/subscribers', method: 'POST', data }),
    }),
  }),
});

export const { useSubscribeToNewsletterMutation } = newsletterApi;
