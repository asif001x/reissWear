import {
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  PAYMENT_SUBMISSION_STATUSES,
} from '@shop/shared/constants/commerce';

// Readable names for the shared order constants (storefront and admin).

export const ORDER_STATUS_LABELS = {
  [ORDER_STATUSES.PENDING]: 'Placed',
  [ORDER_STATUSES.CONFIRMED]: 'Confirmed',
  [ORDER_STATUSES.PROCESSING]: 'Being prepared',
  [ORDER_STATUSES.SHIPPED]: 'Shipped',
  [ORDER_STATUSES.DELIVERED]: 'Delivered',
  [ORDER_STATUSES.CANCELLED]: 'Cancelled',
};

/** Staff wording (the admin talks about the workflow, not the customer's view). */
export const ADMIN_ORDER_STATUS_LABELS = {
  ...ORDER_STATUS_LABELS,
  [ORDER_STATUSES.PENDING]: 'Pending',
  [ORDER_STATUSES.PROCESSING]: 'Processing',
};

export const PAYMENT_STATUS_LABELS = {
  [PAYMENT_STATUSES.UNPAID]: 'Unpaid',
  [PAYMENT_STATUSES.SUBMITTED]: 'Awaiting verification',
  [PAYMENT_STATUSES.UNDER_REVIEW]: 'Under review',
  [PAYMENT_STATUSES.REJECTED]: 'Payment rejected',
  [PAYMENT_STATUSES.PAID]: 'Paid',
  [PAYMENT_STATUSES.VOIDED]: 'Not charged',
  [PAYMENT_STATUSES.REFUNDED]: 'Refunded',
};

export const PAYMENT_METHOD_LABELS = { cod: 'Cash on delivery' };

/** The customer-facing payment banner for a manual (prepaid) order. */
export const CUSTOMER_PAYMENT_BADGES = {
  [PAYMENT_STATUSES.UNPAID]: 'Payment due',
  [PAYMENT_STATUSES.SUBMITTED]: 'Payment Submitted — Awaiting Admin Verification',
  [PAYMENT_STATUSES.UNDER_REVIEW]: 'Payment Submitted — Awaiting Admin Verification',
  [PAYMENT_STATUSES.REJECTED]: 'Payment Rejected — Please Resubmit',
  [PAYMENT_STATUSES.PAID]: 'Payment Verified',
  [PAYMENT_STATUSES.VOIDED]: 'Not charged',
  [PAYMENT_STATUSES.REFUNDED]: 'Refunded',
};

export const SUBMISSION_STATUS_LABELS = {
  [PAYMENT_SUBMISSION_STATUSES.SUBMITTED]: 'Submitted',
  [PAYMENT_SUBMISSION_STATUSES.UNDER_REVIEW]: 'Under review',
  [PAYMENT_SUBMISSION_STATUSES.VERIFIED]: 'Verified',
  [PAYMENT_SUBMISSION_STATUSES.REJECTED]: 'Rejected',
  [PAYMENT_SUBMISSION_STATUSES.WITHDRAWN]: 'Withdrawn',
  [PAYMENT_SUBMISSION_STATUSES.CANCELLED]: 'Closed (order cancelled)',
};

export const ACCOUNT_TYPE_LABELS = { personal: 'Personal', merchant: 'Merchant', agent: 'Agent' };

/** Staff action names for a transition to `status`. */
export const TRANSITION_LABELS = {
  [ORDER_STATUSES.CONFIRMED]: 'Confirm order',
  [ORDER_STATUSES.PROCESSING]: 'Start processing',
  [ORDER_STATUSES.SHIPPED]: 'Mark as shipped',
  [ORDER_STATUSES.DELIVERED]: 'Mark as delivered',
};

export const statusTone = (status) =>
  ({
    [ORDER_STATUSES.CANCELLED]: 'red',
    [ORDER_STATUSES.DELIVERED]: 'green',
    [ORDER_STATUSES.SHIPPED]: 'blue',
  })[status] ?? 'amber';

/** "3–5 working days" from a method's estimate, or null. */
export function deliveryEstimate({ estimatedDaysMin: min, estimatedDaysMax: max }) {
  if (min === null && max === null) return null;
  if (min !== null && max !== null && min !== max) return `${min}–${max} working days`;
  const days = min ?? max;
  return days === 1 ? '1 working day' : `${days} working days`;
}

export const formatOrderDate = (value) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(value));

export const formatOrderDateTime = (value) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
