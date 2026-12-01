import { Link, useSearchParams } from 'react-router';
import { ALL_PERMISSIONS, PERMISSIONS } from '@shop/shared/constants/permissions';
import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import Icon from '../../../components/ui/Icon.jsx';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { cn } from '../../../lib/cn.js';
import ApiStatus from '../../system/components/ApiStatus.jsx';
import { useListInventoryQuery } from '../api/inventoryApi.js';
import { useListAdminProductsQuery } from '../api/productsApi.js';
import { useListStaffQuery } from '../api/staffApi.js';
import AdminCard from '../components/AdminCard.jsx';
import AdminPageHeader from '../components/AdminPageHeader.jsx';
import { RoleBadge } from '../components/AdminStatusBadge.jsx';
import { AdminEmptyState } from '../components/AdminStates.jsx';
import {
  LowStockAlerts,
  PendingPayments,
  RecentActivity,
  RecentOrders,
  TopProducts,
} from '../dashboard/DashboardPanels.jsx';
import SalesOverview from '../dashboard/SalesOverview.jsx';
import SummaryCards from '../dashboard/SummaryCards.jsx';
import { periodFrom } from '../dashboard/periods.js';
import { CARD_SURFACE } from '../dashboard/surface.js';
import { PERMISSION_GROUPS } from '../labels.js';
import { ADMIN_NAVIGATION, UPCOMING_MODULES } from '../navigation.js';

/** The existing panels sit on the same lifted surface as the new widgets. */
const PANEL = cn('border-0 shadow-none', CARD_SURFACE);

const SECTION_DESCRIPTIONS = {
  '/admin/orders': 'Orders, status changes, cancellations and cash payments.',
  '/admin/payments': 'Verify or reject bKash and Nagad payment submissions.',
  '/admin/products': 'Products, variants, prices, images and publishing.',
  '/admin/categories': 'The category tree used for navigation and filters.',
  '/admin/brands': 'Brands and their logos.',
  '/admin/inventory': 'Stock levels, adjustments and stock history.',
  '/admin/staff': 'Invite staff, change roles, suspend or remove accounts.',
  '/admin/roles': 'Review roles and the permissions they grant.',
  '/admin/audit-logs': 'Staff actions and security events.',
  '/admin/shipping': 'Delivery options and their fees.',
  '/admin/payment-methods': 'Cash on delivery, bKash, Nagad and receiving accounts.',
  '/admin/settings': 'Store identity, home page banner and sign-up rules.',
};

/** One real number: `meta.total` of a filtered list request (`result` of an RTK Query hook). */
function CountTile({ label, to, result }) {
  const { data, isLoading, isError } = result;
  return (
    <Link
      to={to}
      className="rounded-xl bg-linear-to-br from-slate-50 to-white px-4 py-3 ring-1 ring-slate-200/70 transition ring-inset hover:-translate-y-0.5 hover:shadow-md"
    >
      <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-slate-900">
        {isLoading ? (
          <Skeleton className="h-7 w-10 rounded bg-slate-200/70" />
        ) : isError ? (
          <span className="text-sm font-normal text-slate-500">Unavailable</span>
        ) : (
          (data.pagination?.total ?? 0)
        )}
      </p>
    </Link>
  );
}

function StaffCount({ label, status }) {
  const result = useListStaffQuery({ status, limit: 1 });
  return <CountTile label={label} to={`/admin/staff?status=${status}`} result={result} />;
}

function ProductCount({ label, status }) {
  const result = useListAdminProductsQuery({ status, limit: 1 });
  return <CountTile label={label} to={`/admin/products?status=${status}`} result={result} />;
}

function StockCount({ label, stock }) {
  const result = useListInventoryQuery({ stock, limit: 1 });
  return <CountTile label={label} to={`/admin/inventory?stock=${stock}`} result={result} />;
}

/**
 * Landing page for every staff member. Every widget shows real data from the API and appears
 * only for staff holding its permission (the API checks again): summary cards, sales analytics
 * and top products (`analytics:read`), recent and pending orders (`order:read`), pending
 * payments (`payment:read`), low stock (`inventory:read`), products (`product:read`), staff
 * (`staff:manage`) and recent activity (`audit:read`). Modules that do not exist yet are listed
 * as such and never simulated. The sales period is in the URL (`?period=`).
 */
export default function DashboardPage() {
  const { can, user } = usePermissions();
  const [searchParams, setSearchParams] = useSearchParams();
  const period = periodFrom(searchParams);
  const sections = ADMIN_NAVIGATION.filter((item) => item.permission && can(item.permission));
  const isSuperAdmin = user?.role === SYSTEM_ROLES.SUPER_ADMIN;
  const granted = isSuperAdmin ? ALL_PERMISSIONS.length : (user?.permissions?.length ?? 0);
  const groups = PERMISSION_GROUPS.filter((g) => g.permissions.some((p) => can(p)));

  const canAnalytics = can(PERMISSIONS.ANALYTICS_READ);
  const canOrders = can(PERMISSIONS.ORDER_READ);

  const changePeriod = (next) =>
    setSearchParams(
      (params) => {
        const updated = new URLSearchParams(params);
        if (next === 'daily') updated.delete('period');
        else updated.set('period', next);
        return updated;
      },
      { replace: true, preventScrollReset: true },
    );

  return (
    <>
      <AdminPageHeader
        title="Dashboard"
        description={user?.name ? `Welcome back, ${user.name}.` : 'Welcome back.'}
      />
      <div className="space-y-6">
        <SummaryCards period={period} />

        <div className="grid grid-flow-row-dense gap-6 lg:grid-cols-3">
          {canAnalytics && (
            <SalesOverview
              period={period}
              onPeriodChange={changePeriod}
              className="lg:col-span-2"
            />
          )}
          {can(PERMISSIONS.PAYMENT_READ) && <PendingPayments />}
          {canOrders && <RecentOrders className="lg:col-span-2" />}
          {canAnalytics && <TopProducts period={period} />}
          {can(PERMISSIONS.INVENTORY_READ) && <LowStockAlerts />}
          {can(PERMISSIONS.AUDIT_READ) && <RecentActivity className="lg:col-span-2" />}

          <AdminCard title="Your account" className={cn(PANEL, 'lg:col-span-1')}>
            <div className="space-y-3">
              <div className="min-w-0">
                {user?.name && <p className="font-medium text-slate-900">{user.name}</p>}
                <p className="truncate text-sm text-slate-600">{user?.email}</p>
              </div>
              <RoleBadge name={user?.roleName} slug={user?.role} />
              <p className="text-sm text-slate-600">
                {isSuperAdmin
                  ? 'Full access to every admin area.'
                  : `${granted} of ${ALL_PERMISSIONS.length} permissions.`}
              </p>
              {groups.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-medium tracking-wide text-slate-500 uppercase">
                    Access to
                  </p>
                  <ul className="flex flex-wrap gap-1.5">
                    {groups.map((group) => (
                      <li
                        key={group.resource}
                        className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700"
                      >
                        {group.label}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </AdminCard>

          {(can(PERMISSIONS.PRODUCT_READ) || can(PERMISSIONS.INVENTORY_READ)) && (
            <AdminCard title="Catalogue" className={cn(PANEL, 'lg:col-span-2')}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {can(PERMISSIONS.PRODUCT_READ) && (
                  <>
                    <ProductCount label="Active products" status="active" />
                    <ProductCount label="Drafts" status="draft" />
                  </>
                )}
                {can(PERMISSIONS.INVENTORY_READ) && (
                  <>
                    <StockCount label="Low-stock variants" stock="low" />
                    <StockCount label="Out of stock" stock="out" />
                  </>
                )}
              </div>
            </AdminCard>
          )}

          {can(PERMISSIONS.STAFF_MANAGE) && (
            <AdminCard title="Staff" className={cn(PANEL, 'lg:col-span-2')}>
              <div className="grid gap-3 sm:grid-cols-3">
                <StaffCount label="Active" status="active" />
                <StaffCount label="Pending invitations" status="invited" />
                <StaffCount label="Suspended" status="suspended" />
              </div>
            </AdminCard>
          )}

          <AdminCard title="System" className={cn(PANEL, 'lg:col-span-1')}>
            <ApiStatus />
          </AdminCard>

          <AdminCard title="Admin areas" className={cn(PANEL, 'lg:col-span-3')}>
            {sections.length ? (
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {sections.map((item) => (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      className="flex h-full items-start gap-3 rounded-lg border border-slate-200 p-4 hover:border-brand-500 hover:bg-brand-50/40"
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">
                        <Icon name={item.icon} />
                      </span>
                      <span>
                        <span className="block text-sm font-medium text-slate-900">
                          {item.label}
                        </span>
                        <span className="block text-sm text-slate-600">
                          {SECTION_DESCRIPTIONS[item.to]}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-600">
                Your role does not include any admin areas yet. They appear here as soon as a Super
                Admin grants the permissions.
              </p>
            )}
          </AdminCard>

          <AdminCard
            title="Coming in later phases"
            description="These areas are not available yet. No data is shown until they exist."
            className={cn(PANEL, 'lg:col-span-3')}
            flush
          >
            <ul className="grid divide-y divide-slate-100 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4">
              {UPCOMING_MODULES.map((module) => (
                <li key={module.label}>
                  <AdminEmptyState
                    icon={module.icon}
                    title={module.label}
                    description={`Not available yet (${module.phase}).`}
                  />
                </li>
              ))}
            </ul>
          </AdminCard>
        </div>
      </div>
    </>
  );
}
