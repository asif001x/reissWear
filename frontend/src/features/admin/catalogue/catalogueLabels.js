import { CATALOGUE_LIMITS, IMAGE_UPLOAD } from '@shop/shared/constants/catalogue';

// Readable names for the shared catalogue values (@shop/shared/constants/catalogue).

export const CATALOGUE_STATUS_LABELS = { active: 'Active', inactive: 'Inactive' };

export const PRODUCT_STATUS_LABELS = { draft: 'Draft', active: 'Active', archived: 'Archived' };

export const PRODUCT_TYPE_LABELS = { simple: 'Simple', variable: 'With variants' };

export const VARIANT_STATUS_LABELS = { active: 'Active', inactive: 'Inactive' };

export const STOCK_STATUS_LABELS = {
  in_stock: 'In stock',
  low_stock: 'Low stock',
  out_of_stock: 'Out of stock',
};

export const STOCK_FILTER_LABELS = { in: 'In stock', low: 'Low stock', out: 'Out of stock' };

export const INVENTORY_REASON_LABELS = {
  restock: 'Restock',
  return: 'Customer return',
  damaged: 'Damaged',
  lost: 'Lost or stolen',
  correction: 'Count correction',
  initial: 'Opening stock',
  sale: 'Sale',
  cancellation: 'Order cancelled',
  reservation_release: 'Reservation released',
};

/** Client-side check before uploading (the API re-checks the actual content). */
export function imageFileProblem(file) {
  if (!file) return 'Choose an image.';
  if (!IMAGE_UPLOAD.ACCEPTED_TYPES.includes(file.type)) {
    return 'Use a JPEG, PNG, WebP or AVIF image.';
  }
  if (file.size > IMAGE_UPLOAD.MAX_BYTES) {
    return `Images can be at most ${IMAGE_UPLOAD.MAX_BYTES / (1024 * 1024)} MB.`;
  }
  return null;
}

export const ACCEPT_IMAGES = IMAGE_UPLOAD.ACCEPTED_TYPES.join(',');

export const MAX_CATEGORY_LEVEL = CATALOGUE_LIMITS.CATEGORY_MAX_DEPTH - 1;

/** Tree → flat list in display order, each with its level and full path. */
export function flattenCategoryTree(nodes, out = []) {
  for (const node of nodes) {
    out.push(node);
    flattenCategoryTree(node.children ?? [], out);
  }
  return out;
}
