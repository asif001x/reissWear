import {
  AUDIT_OUTCOMES,
  AUDIT_TARGET_TYPES,
  isKnownAuditAction,
} from '@shop/shared/constants/audit';
import { email, objectId } from '@shop/shared/schemas/common';

/** Filters kept in the URL. `from` / `to` are calendar days (YYYY-MM-DD) in local time. */
export const AUDIT_FILTER_KEYS = [
  'action',
  'outcome',
  'actor',
  'actorEmail',
  'targetType',
  'targetId',
  'from',
  'to',
];

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const startOfDay = (day) => new Date(`${day}T00:00:00`).toISOString();
const endOfDay = (day) => new Date(`${day}T23:59:59.999`).toISOString();

/**
 * Validates form values the way the API will, so a bad filter shows a message instead of a
 * 400. Returns `{ errors }` keyed by field, empty when valid.
 */
export function validateAuditFilters(values) {
  const errors = {};
  if (values.action && !isKnownAuditAction(values.action)) errors.action = 'Unknown event';
  if (values.outcome && !Object.values(AUDIT_OUTCOMES).includes(values.outcome)) {
    errors.outcome = 'Unknown outcome';
  }
  if (values.actorEmail && !email.safeParse(values.actorEmail).success) {
    errors.actorEmail = 'Enter a full email address';
  }
  if (values.targetType && !Object.values(AUDIT_TARGET_TYPES).includes(values.targetType)) {
    errors.targetType = 'Unknown target type';
  }
  if (values.targetId) {
    if (!objectId.safeParse(values.targetId).success) {
      errors.targetId = 'Enter a 24-character id';
    } else if (!values.targetType) {
      errors.targetId = 'Choose a target type too';
    }
  }
  for (const key of ['from', 'to']) {
    if (values[key] && !DAY.test(values[key])) errors[key] = 'Enter a valid date';
  }
  if (values.from && values.to && !errors.from && !errors.to && values.from > values.to) {
    errors.to = 'The end date must be after the start date';
  }
  return { errors };
}

/** URL filters → API query (dates become the start / end of the local day). */
export function toAuditQuery(filters, { limit, cursor }) {
  const query = { limit, cursor };
  for (const key of AUDIT_FILTER_KEYS) {
    const value = filters[key];
    if (!value) continue;
    if (key === 'from') query.from = startOfDay(value);
    else if (key === 'to') query.to = endOfDay(value);
    else if (key === 'actorEmail') query.actorEmail = value.trim().toLowerCase();
    else query[key] = value;
  }
  return query;
}
