import { PAYMENT_SUBMISSION_STATUSES as S } from '@shop/shared/constants/commerce';
import { SUBMISSION_STATUS_LABELS } from '../../orders/orderLabels.js';
import { Pill } from '../components/AdminStatusBadge.jsx';

const TONES = {
  [S.SUBMITTED]: 'amber',
  [S.UNDER_REVIEW]: 'blue',
  [S.VERIFIED]: 'green',
  [S.REJECTED]: 'red',
  [S.WITHDRAWN]: 'slate',
  [S.CANCELLED]: 'slate',
};

export const SubmissionStatusPill = ({ status }) => (
  <Pill tone={TONES[status] ?? 'slate'}>{SUBMISSION_STATUS_LABELS[status] ?? status}</Pill>
);
