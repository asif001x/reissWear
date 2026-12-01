import { baseApi } from '../../../api/baseApi.js';
import { cleanParams, toPage } from '../../../api/params.js';

const LIST = { type: 'Staff', id: 'LIST' };

/**
 * Staff management (docs/API_DOCUMENTATION.md §10, Milestone 2B). Every endpoint needs
 * `staff:manage`; the API enforces it and every guard (self actions, Super Admin, escalation,
 * last Super Admin). Changes also add audit entries, so the audit log cache is invalidated.
 */
export const staffApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** GET /admin/staff?page&limit&status&roleId&q → { items: staff[], pagination } */
    listStaff: build.query({
      query: (params) => ({ url: '/admin/staff', params: cleanParams(params) }),
      transformResponse: toPage,
      providesTags: (result) => [
        LIST,
        ...(result?.items ?? []).map((staff) => ({ type: 'Staff', id: staff.id })),
      ],
    }),
    getStaff: build.query({
      query: (staffId) => ({ url: `/admin/staff/${staffId}` }),
      transformResponse: (data) => data.staff,
      providesTags: (result, error, staffId) => [{ type: 'Staff', id: staffId }],
    }),
    inviteStaff: build.mutation({
      query: (body) => ({ url: '/admin/staff', method: 'POST', data: body }),
      transformResponse: (data) => data.staff,
      invalidatesTags: (result) => (result ? [LIST, 'Role', 'AuditLog'] : []),
    }),
    updateStaff: build.mutation({
      query: ({ staffId, ...changes }) => ({
        url: `/admin/staff/${staffId}`,
        method: 'PATCH',
        data: changes,
      }),
      transformResponse: (data) => data.staff,
      invalidatesTags: (result, error, { staffId }) =>
        result ? [{ type: 'Staff', id: staffId }, LIST, 'Role', 'AuditLog'] : [],
    }),
    removeStaff: build.mutation({
      query: (staffId) => ({ url: `/admin/staff/${staffId}`, method: 'DELETE' }),
      invalidatesTags: (result, error) => (error ? [] : [LIST, 'Role', 'AuditLog']),
    }),
    resendInvite: build.mutation({
      query: (staffId) => ({ url: `/admin/staff/${staffId}/resend-invite`, method: 'POST' }),
      transformResponse: (data) => data.staff,
      invalidatesTags: (result, error, staffId) =>
        result ? [{ type: 'Staff', id: staffId }, LIST, 'AuditLog'] : [],
    }),
  }),
});

export const {
  useListStaffQuery,
  useGetStaffQuery,
  useInviteStaffMutation,
  useUpdateStaffMutation,
  useRemoveStaffMutation,
  useResendInviteMutation,
} = staffApi;
