import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { useListNewsletterSubscribersQuery } from '../api/newsletterApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import AdminPagination from '../components/AdminPagination.jsx';
import AdminSearchFilters from '../components/AdminSearchFilters.jsx';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../components/AdminStates.jsx';
import AdminTable from '../components/AdminTable.jsx';
import PermissionGuard from '../components/PermissionGuard.jsx';
import { Time } from '../format.jsx';
import { useListParams } from '../useListParams.js';

const PAGE_SIZE = 25;
const FILTERS = ['q'];

const columns = [
  {
    key: 'email',
    header: 'Email',
    render: (s) =>
      s.email ? <span className="font-medium break-all text-slate-900">{s.email}</span> : '—',
  },
  {
    key: 'phone',
    header: 'Phone',
    className: 'whitespace-nowrap',
    render: (s) => (s.phone ? <span className="font-medium text-slate-900">{s.phone}</span> : '—'),
  },
  {
    key: 'createdAt',
    header: 'Subscribed',
    className: 'whitespace-nowrap',
    render: (s) => <Time value={s.createdAt} />,
  },
];

function NewsletterSubscribers() {
  const { page, filters, update, hrefFor, clear, hasFilters } = useListParams(FILTERS);
  const { data, error, isLoading, isFetching, refetch } = useListNewsletterSubscribersQuery({
    page,
    limit: PAGE_SIZE,
    ...filters,
  });

  return (
    <>
      <AdminPageHeader
        title="Newsletter"
        description="Email addresses and phone numbers people entered in the newsletter sign-up on the home page, newest first."
        breadcrumbs={[{ label: 'Dashboard', to: '/admin' }, { label: 'Newsletter' }]}
      />
      <AdminCard flush>
        <AdminSearchFilters
          query={filters.q}
          onSearch={(q) => update({ q })}
          placeholder="Part of an email or phone number"
          hasFilters={hasFilters}
          onClear={clear}
        />
        {isLoading ? (
          <AdminLoadingState label="Loading subscribers…" />
        ) : error ? (
          <div className="p-4">
            <AdminErrorState title="Could not load subscribers" error={error} onRetry={refetch} />
          </div>
        ) : data.items.length === 0 ? (
          <AdminEmptyState
            icon={filters.q ? 'search' : 'mail'}
            title={filters.q ? 'No subscribers match this search' : 'No subscribers yet'}
            description={
              filters.q
                ? 'Try a different search or clear it.'
                : 'Addresses appear here when people sign up on the home page.'
            }
          />
        ) : (
          <div aria-busy={isFetching || undefined}>
            <AdminTable caption="Newsletter subscribers" columns={columns} rows={data.items} />
            <AdminPagination pagination={data.pagination} hrefFor={hrefFor} noun="subscribers" />
          </div>
        )}
      </AdminCard>
    </>
  );
}

/** /admin/newsletter (needs `customer:read`: subscriber emails are customer data). */
export default function NewsletterSubscribersPage() {
  return (
    <PermissionGuard permission={PERMISSIONS.CUSTOMER_READ}>
      <NewsletterSubscribers />
    </PermissionGuard>
  );
}
