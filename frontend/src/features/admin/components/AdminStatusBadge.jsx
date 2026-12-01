import { SYSTEM_ROLES } from '@shop/shared/constants/roles';
import { cn } from '../../../lib/cn.js';
import { STAFF_STATUS_LABELS } from '../labels.js';

const TONES = {
  green: 'bg-green-50 text-green-800 ring-green-600/20',
  amber: 'bg-amber-50 text-amber-900 ring-amber-600/20',
  red: 'bg-red-50 text-red-800 ring-red-600/20',
  slate: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  brand: 'bg-brand-50 text-brand-800 ring-brand-600/20',
  blue: 'bg-sky-50 text-sky-800 ring-sky-600/20',
};

/** Small pill. Colour is never the only signal: the text always says what it means. */
export function Pill({ tone = 'slate', className, children }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const STATUS_TONES = { active: 'green', invited: 'amber', suspended: 'red' };

export function StaffStatusBadge({ status }) {
  return (
    <Pill tone={STATUS_TONES[status] ?? 'slate'}>{STAFF_STATUS_LABELS[status] ?? status}</Pill>
  );
}

export function RoleBadge({ name, slug }) {
  if (!name) return <Pill tone="red">No role</Pill>;
  return <Pill tone={slug === SYSTEM_ROLES.SUPER_ADMIN ? 'brand' : 'blue'}>{name}</Pill>;
}

const OUTCOME_TONES = { success: 'green', failure: 'amber', denied: 'red' };
const OUTCOME_LABELS = { success: 'Success', failure: 'Failed', denied: 'Denied' };

export function OutcomeBadge({ outcome }) {
  return <Pill tone={OUTCOME_TONES[outcome] ?? 'slate'}>{OUTCOME_LABELS[outcome] ?? outcome}</Pill>;
}
