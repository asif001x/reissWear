import { Pill } from '../../components/AdminStatusBadge.jsx';
import {
  CATALOGUE_STATUS_LABELS,
  PRODUCT_STATUS_LABELS,
  STOCK_STATUS_LABELS,
  VARIANT_STATUS_LABELS,
} from '../catalogueLabels.js';

const CATALOGUE_TONES = { active: 'green', inactive: 'slate' };
const PRODUCT_TONES = { draft: 'amber', active: 'green', archived: 'slate' };
const STOCK_TONES = { in_stock: 'green', low_stock: 'amber', out_of_stock: 'red' };

/** Category or brand status. */
export function CatalogueStatusBadge({ status }) {
  return (
    <Pill tone={CATALOGUE_TONES[status] ?? 'slate'}>
      {CATALOGUE_STATUS_LABELS[status] ?? status}
    </Pill>
  );
}

export function ProductStatusBadge({ status }) {
  return (
    <Pill tone={PRODUCT_TONES[status] ?? 'slate'}>{PRODUCT_STATUS_LABELS[status] ?? status}</Pill>
  );
}

export function VariantStatusBadge({ status }) {
  return (
    <Pill tone={CATALOGUE_TONES[status] ?? 'slate'}>{VARIANT_STATUS_LABELS[status] ?? status}</Pill>
  );
}

export function StockBadge({ status }) {
  return <Pill tone={STOCK_TONES[status] ?? 'slate'}>{STOCK_STATUS_LABELS[status] ?? status}</Pill>;
}
