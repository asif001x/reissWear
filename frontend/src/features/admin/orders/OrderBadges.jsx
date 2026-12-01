import { ORDER_STATUSES, PAYMENT_STATUSES } from '@shop/shared/constants/commerce';
import { ADMIN_ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS } from '../../orders/orderLabels.js';
import { Pill } from '../components/AdminStatusBadge.jsx';

const STATUS_TONES = {
  [ORDER_STATUSES.PENDING]: 'amber',
  [ORDER_STATUSES.CONFIRMED]: 'blue',
  [ORDER_STATUSES.PROCESSING]: 'brand',
  [ORDER_STATUSES.SHIPPED]: 'blue',
  [ORDER_STATUSES.DELIVERED]: 'green',
  [ORDER_STATUSES.CANCELLED]: 'red',
};

const PAYMENT_TONES = {
  [PAYMENT_STATUSES.UNPAID]: 'amber',
  [PAYMENT_STATUSES.SUBMITTED]: 'blue',
  [PAYMENT_STATUSES.UNDER_REVIEW]: 'brand',
  [PAYMENT_STATUSES.REJECTED]: 'red',
  [PAYMENT_STATUSES.PAID]: 'green',
  [PAYMENT_STATUSES.VOIDED]: 'slate',
  [PAYMENT_STATUSES.REFUNDED]: 'slate',
};

export const OrderStatusPill = ({ status }) => (
  <Pill tone={STATUS_TONES[status] ?? 'slate'}>{ADMIN_ORDER_STATUS_LABELS[status] ?? status}</Pill>
);

export const PaymentStatusPill = ({ status }) => (
  <Pill tone={PAYMENT_TONES[status] ?? 'slate'}>{PAYMENT_STATUS_LABELS[status] ?? status}</Pill>
);
