import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AUDIT_OUTCOMES, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import Button from '../../../components/ui/Button.jsx';
import Icon from '../../../components/ui/Icon.jsx';
import Input from '../../../components/ui/Input.jsx';
import Select from '../../../components/ui/Select.jsx';
import { useListAuditLogsQuery } from '../api/auditApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import { PageControl } from '../components/AdminPagination.jsx';
import { OutcomeBadge, Pill } from '../components/AdminStatusBadge.jsx';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import AdminTable from '../components/AdminTable.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { Time } from '../format.jsx';
import { AUDIT_ACTION_GROUPS, AUDIT_TARGET_LABELS, auditActionLabel } from '../labels.js';
import { ActorLabel, TargetLabel } from './AuditEventDetails.jsx';
import { AUDIT_FILTER_KEYS, toAuditQuery, validateAuditFilters } from './auditFilters.js';

const PAGE_SIZE = 25;
const OUTCOME_LABELS = { success: 'Success', failure: 'Failed', denied: 'Denied' };
const columns = [
  {
    key: 'createdAt',
    header: 'When',
    className: 'whitespace-nowrap',
    render: (entry) => <Time value={entry.createdAt} seconds />,
  },
  {
    key: 'action',
    header: 'Event',
    render: (entry) => (
      <Link
        to={`/admin/audit-logs/${entry.id}`}
        className="font-medium text-slate-900 hover:text-brand-700 hover:underline"
      >
        {auditActionLabel(entry.action)}
      </Link>
    ),
  },
  { key: 'actor', header: 'Actor', render: (entry) => <ActorLabel actor={entry.actor} /> },
  {
    key: 'target',
    header: 'Target',
    className: 'hidden md:table-cell',
    render: (entry) => <TargetLabel target={entry.target} />,
  },
  {
    key: 'outcome',
    header: 'Outcome',
    render: (entry) => <OutcomeBadge outcome={entry.outcome} />,
  },
];

function FilterForm({ initial, onApply, onClear, hasFilters }) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));

  return (
    <form
      noValidate
      aria-label="Audit log filters"
      className="space-y-3 border-b border-slate-200 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const result = validateAuditFilters(values);
        setErrors(result.errors);
        if (!Object.keys(result.errors).length) onApply(values);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select label="Event" value={values.action} onChange={set('action')} error={errors.action}>
          <option value="">All events</option>
          {AUDIT_ACTION_GROUPS.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.actions.map((action) => (
                <option key={action} value={action}>
                  {auditActionLabel(action)}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        <Select label="Outcome" value={values.outcome} onChange={set('outcome')}>
          <option value="">Any outcome</option>
          {Object.values(AUDIT_OUTCOMES).map((outcome) => (
            <option key={outcome} value={outcome}>
              {OUTCOME_LABELS[outcome]}
            </option>
          ))}
        </Select>
        <Input
          label="Actor email"
          type="email"
          value={values.actorEmail}
          onChange={set('actorEmail')}
          error={errors.actorEmail}
          className="h-10 rounded-md border-slate-300"
        />
        <Select label="Target type" value={values.targetType} onChange={set('targetType')}>
          <option value="">Any target</option>
          {Object.values(AUDIT_TARGET_TYPES).map((type) => (
            <option key={type} value={type}>
              {AUDIT_TARGET_LABELS[type] ?? type}
            </option>
          ))}
        </Select>
        <Input
          label="Target id"
          value={values.targetId}
          onChange={set('targetId')}
          error={errors.targetId}
          spellCheck={false}
          className="h-10 rounded-md border-slate-300 font-mono"
        />
        <Input
          label="From"
          type="date"
          value={values.from}
          onChange={set('from')}
          error={errors.from}
          className="h-10 rounded-md border-slate-300"
        />
        <Input
          label="To"
          type="date"
          value={values.to}
          onChange={set('to')}
          error={errors.to}
          className="h-10 rounded-md border-slate-300"
        />
        <div className="flex items-end gap-2">
          <Button type="submit" className="flex-1">
            Apply filters
          </Button>
          {hasFilters && (
            <Button variant="ghost" onClick={onClear}>
              Clear
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}

function AuditLog() {
  const [params, setParams] = useSearchParams();
  // Cursors of the pages before this one, for "Previous" (cursor pagination has no page numbers).
  const [previous, setPrevious] = useState([]);
  const filters = Object.fromEntries(AUDIT_FILTER_KEYS.map((key) => [key, params.get(key) ?? '']));
  const cursor = params.get('cursor') ?? undefined;
  const hasFilters = AUDIT_FILTER_KEYS.some((key) => filters[key]);
  const { data, error, isLoading, isFetching, refetch } = useListAuditLogsQuery(
    toAuditQuery(filters, { limit: PAGE_SIZE, cursor }),
  );

  const go = (nextFilters, nextCursor) => {
    const next = new URLSearchParams();
    for (const key of AUDIT_FILTER_KEYS) if (nextFilters[key]) next.set(key, nextFilters[key]);
    if (nextCursor) next.set('cursor', nextCursor);
    setParams(next);
  };
  const apply = (values) => {
    setPrevious([]);
    go(values);
  };

  return (
    <>
      <AdminPageHeader
        title="Audit log"
        description="Staff actions and security events, newest first. Entries cannot be edited or deleted."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Audit log' }]}
        actions={
          <Button variant="secondary" onClick={refetch} loading={isFetching && !isLoading}>
            Refresh
          </Button>
        }
      />
      <AdminCard flush>
        {/* Re-mounted when the URL filters change (back/forward), so the form shows them. */}
        <FilterForm
          key={AUDIT_FILTER_KEYS.map((key) => filters[key]).join('|')}
          initial={filters}
          hasFilters={hasFilters}
          onApply={apply}
          onClear={() => apply({})}
        />
        {filters.actor && (
          <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2 text-sm">
            <Pill>Actor id: {filters.actor}</Pill>
            <button
              type="button"
              className="text-brand-700 hover:underline"
              onClick={() => apply({ ...filters, actor: '' })}
            >
              Remove
            </button>
          </div>
        )}
        {isLoading ? (
          <AdminLoadingState label="Loading audit log…" />
        ) : error ? (
          <div className="p-4">
            <AdminErrorState title="Could not load the audit log" error={error} onRetry={refetch} />
          </div>
        ) : data.items.length === 0 ? (
          <AdminEmptyState
            icon="list"
            title={hasFilters ? 'No events match these filters' : 'No events yet'}
            description={
              hasFilters
                ? 'Try a wider date range or fewer filters.'
                : 'Staff actions and security events appear here as they happen.'
            }
          />
        ) : (
          <div aria-busy={isFetching || undefined}>
            <AdminTable caption="Audit log entries" columns={columns} rows={data.items} />
            <nav
              aria-label="Pagination"
              className="flex items-center justify-between gap-3 border-t border-slate-200 px-4 py-3"
            >
              <PageControl
                onClick={
                  cursor
                    ? () => {
                        const rest = previous.slice(0, -1);
                        const back = previous.at(-1);
                        setPrevious(rest);
                        go(filters, back || undefined);
                      }
                    : null
                }
              >
                <Icon name="chevronLeft" className="size-4" />
                {cursor && !previous.length ? 'Newest' : 'Previous'}
              </PageControl>
              <p className="text-sm text-slate-600">{data.items.length} events on this page</p>
              <PageControl
                onClick={
                  data.pagination?.hasNextPage
                    ? () => {
                        setPrevious((list) => [...list, cursor ?? '']);
                        go(filters, data.pagination.nextCursor);
                      }
                    : null
                }
              >
                Older
                <Icon name="chevronRight" className="size-4" />
              </PageControl>
            </nav>
          </div>
        )}
      </AdminCard>
    </>
  );
}

/** /admin/audit-logs (needs `audit:read`). Filters and cursor live in the URL. */
export default function AuditLogPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.AUDIT_READ}>
      <AuditLog />
    </PermissionGuard>
  );
}
