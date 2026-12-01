import { Link } from 'react-router';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { usePermissions } from '../../../hooks/usePermissions.js';
import { OutcomeBadge, Pill } from '../components/AdminStatusBadge.jsx';
import DetailList from '../components/DetailList.jsx';
import { Time } from '../format.jsx';
import { AUDIT_TARGET_LABELS, auditActionLabel } from '../labels.js';

const ACTOR_TYPES = {
  staff: 'Staff',
  customer: 'Customer',
  system: 'System',
  anonymous: 'Not signed in',
};
// Where a target opens in the admin, and the permission needed to open it.
const TARGET_PAGES = {
  staff: ['/admin/staff', PERMISSIONS.STAFF_MANAGE],
  role: ['/admin/roles', PERMISSIONS.ROLE_READ],
  category: ['/admin/categories', PERMISSIONS.CATEGORY_READ],
  brand: ['/admin/brands', PERMISSIONS.BRAND_READ],
  product: ['/admin/products', PERMISSIONS.PRODUCT_READ],
  order: ['/admin/orders', PERMISSIONS.ORDER_READ],
  payment: ['/admin/payments', PERMISSIONS.PAYMENT_READ],
};

const humanizeKey = (key) =>
  key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());

/**
 * Renders event metadata as text, never as HTML. The API already redacted credentials; the
 * marker is shown as a badge so it is not mistaken for a real value.
 */
export function MetadataValue({ value }) {
  if (value === null || value === undefined || value === '') {
    return <span className="text-slate-400">—</span>;
  }
  if (value === '[REDACTED]') return <Pill>Redacted</Pill>;
  if (Array.isArray(value)) {
    if (!value.length) return <span className="text-slate-400">None</span>;
    if (value.every((item) => typeof item !== 'object' || item === null)) {
      return (
        <ul className="flex flex-wrap gap-1">
          {value.map((item, index) => (
            <li key={index}>
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-800">
                {String(item)}
              </code>
            </li>
          ))}
        </ul>
      );
    }
    return (
      <ol className="space-y-2">
        {value.map((item, index) => (
          <li key={index} className="rounded-md border border-slate-200 p-2">
            <MetadataValue value={item} />
          </li>
        ))}
      </ol>
    );
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    if (!entries.length) return <span className="text-slate-400">None</span>;
    return (
      <dl className="space-y-1.5">
        {entries.map(([key, item]) => (
          <div key={key} className="grid gap-1 sm:grid-cols-[10rem_1fr]">
            <dt className="text-xs font-medium text-slate-500">{humanizeKey(key)}</dt>
            <dd className="min-w-0 text-sm break-words text-slate-900">
              <MetadataValue value={item} />
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return <span>{String(value)}</span>;
}

/** "Staff · boss@example.com (super_admin)" */
export function ActorLabel({ actor }) {
  return (
    <span className="min-w-0">
      <span className="block truncate text-slate-900">
        {actor.email ?? ACTOR_TYPES[actor.type] ?? actor.type}
      </span>
      <span className="block truncate text-xs text-slate-500">
        {ACTOR_TYPES[actor.type] ?? actor.type}
        {actor.role ? ` · ${actor.role}` : ''}
      </span>
    </span>
  );
}

/** Link to the target when the viewer may open it; otherwise the type and id as text. */
export function TargetLabel({ target }) {
  const { can } = usePermissions();
  if (!target) return <span className="text-slate-400">—</span>;
  const label = AUDIT_TARGET_LABELS[target.type] ?? target.type;
  const page = TARGET_PAGES[target.type];
  const href = page && can(page[1]) ? `${page[0]}/${target.id}` : null;
  return (
    <span className="min-w-0">
      <span className="block text-slate-900">{label}</span>
      {href ? (
        <Link to={href} className="block truncate font-mono text-xs text-brand-700 hover:underline">
          {target.id}
        </Link>
      ) : (
        <span className="block truncate font-mono text-xs text-slate-500">{target.id}</span>
      )}
    </span>
  );
}

/** Every field of one audit entry. */
export default function AuditEventDetails({ entry }) {
  return (
    <div className="space-y-6">
      <DetailList
        items={[
          {
            label: 'Event',
            value: (
              <span>
                {auditActionLabel(entry.action)}{' '}
                <code className="text-xs text-slate-500">{entry.action}</code>
              </span>
            ),
          },
          { label: 'Outcome', value: <OutcomeBadge outcome={entry.outcome} /> },
          { label: 'When', value: <Time value={entry.createdAt} seconds /> },
          { label: 'Actor', value: <ActorLabel actor={entry.actor} /> },
          { label: 'Target', value: <TargetLabel target={entry.target} /> },
          { label: 'IP address', value: entry.ipAddress },
          { label: 'User agent', value: entry.userAgent },
          {
            label: 'Request id',
            value: entry.requestId && <code className="text-xs">{entry.requestId}</code>,
          },
        ]}
      />
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-900">Details</h2>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <MetadataValue value={entry.metadata} />
        </div>
      </div>
    </div>
  );
}
