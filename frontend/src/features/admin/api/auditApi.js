import { baseApi } from '../../../api/baseApi.js';
import { cleanParams, toPage } from '../../../api/params.js';

/**
 * Audit log (docs/API_DOCUMENTATION.md §10, Milestone 2C). Read-only, `audit:read`.
 * Cursor pagination: `pagination` is `{ limit, hasNextPage, nextCursor }`.
 */
export const auditApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    listAuditLogs: build.query({
      query: (params) => ({ url: '/admin/audit-logs', params: cleanParams(params) }),
      transformResponse: toPage,
      providesTags: ['AuditLog'],
    }),
    getAuditLog: build.query({
      query: (auditLogId) => ({ url: `/admin/audit-logs/${auditLogId}` }),
      transformResponse: (data) => data.auditLog,
      providesTags: ['AuditLog'],
    }),
  }),
});

export const { useListAuditLogsQuery, useGetAuditLogQuery } = auditApi;
