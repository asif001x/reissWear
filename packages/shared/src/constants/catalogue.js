// Catalogue constants (Phase 3, docs/DATABASE_SCHEMA.md §2). Shared by the API (validation,
// models) and the admin UI (forms, filters, badges).

/** Categories and brands: inactive ones stay in the admin but are hidden from the storefront. */
export const CATALOGUE_STATUSES = Object.freeze({ ACTIVE: 'active', INACTIVE: 'inactive' });

/**
 * Product lifecycle. Only `active` products are public (Phase 4), and a product can only become
 * `active` when it passes the publishing rules (products.service `publishingIssues`).
 */
export const PRODUCT_STATUSES = Object.freeze({
  DRAFT: 'draft',
  ACTIVE: 'active',
  ARCHIVED: 'archived',
});

/**
 * `simple`: exactly one variant, no options. `variable`: up to 3 options (e.g. Size, Color) and
 * one variant per combination. Both store price and stock on variants (ADR-005).
 */
export const PRODUCT_TYPES = Object.freeze({ SIMPLE: 'simple', VARIABLE: 'variable' });

export const VARIANT_STATUSES = Object.freeze({ ACTIVE: 'active', INACTIVE: 'inactive' });

export const CATALOGUE_LIMITS = Object.freeze({
  // Levels of categories, counting the top level (root → child → grandchild).
  CATEGORY_MAX_DEPTH: 3,
  PRODUCT_MAX_IMAGES: 10,
  PRODUCT_MAX_VARIANTS: 100,
  PRODUCT_MAX_OPTIONS: 3,
  OPTION_MAX_VALUES: 30,
  PRODUCT_MAX_TAGS: 20,
  // Integer minor units: 100 000 000 = 1 000 000.00 in a two-decimal currency.
  MAX_PRICE: 100_000_000,
  MAX_STOCK: 1_000_000,
  // Used when a variant has no threshold of its own.
  DEFAULT_LOW_STOCK_THRESHOLD: 5,
});

/** Most units of one variant a single bag line may hold (storefront bag, Phase 4–5). */
export const CART_MAX_LINE_QUANTITY = 10;

/** Image uploads (docs/SECURITY.md §8). The server's configured size limit is authoritative. */
export const IMAGE_UPLOAD = Object.freeze({
  MAX_BYTES: 5 * 1024 * 1024,
  ACCEPTED_TYPES: Object.freeze(['image/jpeg', 'image/png', 'image/webp', 'image/avif']),
});

export const STOCK_STATUSES = Object.freeze({
  IN_STOCK: 'in_stock',
  LOW_STOCK: 'low_stock',
  OUT_OF_STOCK: 'out_of_stock',
});

/** Stock status of one variant. A threshold of `null` means the store default. */
export function stockStatus(stock, threshold = null) {
  if (stock <= 0) return STOCK_STATUSES.OUT_OF_STOCK;
  const limit = threshold ?? CATALOGUE_LIMITS.DEFAULT_LOW_STOCK_THRESHOLD;
  return stock <= limit ? STOCK_STATUSES.LOW_STOCK : STOCK_STATUSES.IN_STOCK;
}

/** Why a stock level changed (`inventoryMovements.reason`). */
export const INVENTORY_REASONS = Object.freeze({
  // Staff adjustments (POST /admin/inventory/adjust)
  RESTOCK: 'restock',
  RETURN: 'return',
  DAMAGED: 'damaged',
  LOST: 'lost',
  CORRECTION: 'correction',
  // Opening stock entered when a variant is created
  INITIAL: 'initial',
  // Written by order processing (Phase 6+); never accepted from staff
  SALE: 'sale',
  CANCELLATION: 'cancellation',
  RESERVATION_RELEASE: 'reservation_release',
});

/**
 * Reasons staff can pick, and the direction each allows: `in` only adds stock, `out` only
 * removes it, `any` both (a count correction).
 */
export const MANUAL_ADJUSTMENT_REASONS = Object.freeze({
  [INVENTORY_REASONS.RESTOCK]: 'in',
  [INVENTORY_REASONS.RETURN]: 'in',
  [INVENTORY_REASONS.DAMAGED]: 'out',
  [INVENTORY_REASONS.LOST]: 'out',
  [INVENTORY_REASONS.CORRECTION]: 'any',
});
