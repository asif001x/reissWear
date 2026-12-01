import { Link, useParams } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { useGetAuditLogQuery } from '../api/auditApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import { AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { auditActionLabel } from '../labels.js';
import AuditEventDetails from './AuditEventDetails.jsx';

const notFound = {
  title: 'Audit entry not found',
  description: 'Entries are kept for 365 days.',
  action: (
    <Link to="/admin/audit-logs" className="text-sm font-medium text-brand-700 hover:underline">
      Back to the audit log
    </Link>
  ),
};

function AuditLogDetail() {
  const { auditLogId } = useParams();
  const { data, error, isLoading, refetch } = useGetAuditLogQuery(auditLogId);

  if (isLoading) return <AdminLoadingState label="Loading audit entry…" />;
  if (error) {
    return (
      <AdminErrorState
        title="Could not load this entry"
        error={error}
        onRetry={refetch}
        notFound={notFound}
      />
    );
  }
  const title = auditActionLabel(data.action);
  return (
    <>
      <AdminPageHeader
        title={title}
        breadcrumbs={[
          { label: 'Dashboard', to: '/admin' },
          { label: 'Audit log', to: '/admin/audit-logs' },
          { label: title },
        ]}
      />
      <AdminCard>
        <AuditEventDetails entry={data} />
        {(data.actor.id || data.target) && (
          <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 border-t border-slate-200 pt-4 text-sm">
            {data.actor.id && (
              <Link
                to={`/admin/audit-logs?actor=${data.actor.id}`}
                className="font-medium text-brand-700 hover:underline"
              >
                Other events by this actor
              </Link>
            )}
            {data.target && (
              <Link
                to={`/admin/audit-logs?targetType=${data.target.type}&targetId=${data.target.id}`}
                className="font-medium text-brand-700 hover:underline"
              >
                Other events for this target
              </Link>
            )}
          </div>
        )}
      </AdminCard>
    </>
  );
}

/** /admin/audit-logs/:auditLogId (needs `audit:read`). */
export default function AuditLogDetailPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.AUDIT_READ}>
      <AuditLogDetail />
    </PermissionGuard>
  );
}
