import { baseApi } from '../../../api/baseApi.js';
import { PAGINATION } from '@shop/shared/constants/pagination';
import { cleanParams, toPage } from '../../../api/params.js';

const LIST = { type: 'Role', id: 'LIST' };

/**
 * Roles (docs/API_DOCUMENTATION.md §10, Milestone 2A). Reading needs `role:read`, changes
 * `role:manage`. Editing or deleting a role can change the signed-in user's own permissions,
 * so those refetch the session (the API reads permissions from the database every time).
 */
export const rolesApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** GET /admin/roles?page&limit → { items: role[], pagination }; system roles first. */
    listRoles: build.query({
      query: (params = {}) => ({
        url: '/admin/roles',
        params: cleanParams({ limit: PAGINATION.MAX_LIMIT, ...params }),
      }),
      transformResponse: toPage,
      providesTags: (result) => [
        LIST,
        ...(result?.items ?? []).map((role) => ({ type: 'Role', id: role.id })),
      ],
    }),
    getRole: build.query({
      query: (roleId) => ({ url: `/admin/roles/${roleId}` }),
      transformResponse: (data) => data.role,
      providesTags: (result, error, roleId) => [{ type: 'Role', id: roleId }],
    }),
    createRole: build.mutation({
      query: (body) => ({ url: '/admin/roles', method: 'POST', data: body }),
      transformResponse: (data) => data.role,
      invalidatesTags: (result) => (result ? [LIST, 'AuditLog'] : []),
    }),
    updateRole: build.mutation({
      query: ({ roleId, ...changes }) => ({
        url: `/admin/roles/${roleId}`,
        method: 'PATCH',
        data: changes,
      }),
      transformResponse: (data) => data.role,
      invalidatesTags: (result, error, { roleId }) =>
        result ? [{ type: 'Role', id: roleId }, LIST, 'Staff', 'AuditLog', 'Session'] : [],
    }),
    deleteRole: build.mutation({
      query: (roleId) => ({ url: `/admin/roles/${roleId}`, method: 'DELETE' }),
      invalidatesTags: (result, error) => (error ? [] : [LIST, 'AuditLog', 'Session']),
    }),
  }),
});

export const {
  useListRolesQuery,
  useGetRoleQuery,
  useCreateRoleMutation,
  useUpdateRoleMutation,
  useDeleteRoleMutation,
} = rolesApi;
