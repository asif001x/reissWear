import { describe, expect, it } from 'vitest';
import {
  CATALOGUE_LIMITS,
  MANUAL_ADJUSTMENT_REASONS,
  INVENTORY_REASONS,
  stockStatus,
} from '../src/constants/catalogue.js';
import { PERMISSIONS as P } from '../src/constants/permissions.js';
import { SYSTEM_ROLE_PERMISSIONS } from '../src/constants/roles.js';
import { money } from '../src/schemas/common.js';
import {
  brandCreateBody,
  categoryCreateBody,
  categoryReorderBody,
  categoryUpdateBody,
  idempotencyKey,
  inventoryAdjustBody,
  movementListQuery,
  productCreateBody,
  productListQuery,
  productOptions,
  productUpdateBody,
  toSlug,
  variantCreateBody,
  variantUpdateBody,
} from '../src/schemas/catalogue.js';

const ID = 'a'.repeat(24);
const ok = (schema, value) => schema.safeParse(value).success;

describe('catalogue constants (Phase 3)', () => {
  it('stockStatus uses the variant threshold or the store default', () => {
    expect(stockStatus(0)).toBe('out_of_stock');
    expect(stockStatus(CATALOGUE_LIMITS.DEFAULT_LOW_STOCK_THRESHOLD)).toBe('low_stock');
    expect(stockStatus(CATALOGUE_LIMITS.DEFAULT_LOW_STOCK_THRESHOLD + 1)).toBe('in_stock');
    expect(stockStatus(8, 10)).toBe('low_stock');
    expect(stockStatus(1, 0)).toBe('in_stock');
  });

  it('staff adjustment reasons never include order-processing reasons', () => {
    expect(Object.keys(MANUAL_ADJUSTMENT_REASONS)).not.toContain(INVENTORY_REASONS.SALE);
    expect(Object.keys(MANUAL_ADJUSTMENT_REASONS)).not.toContain(INVENTORY_REASONS.INITIAL);
  });

  it('system roles: the catalog manager manages the catalogue; order managers only read stock', () => {
    const cm = SYSTEM_ROLE_PERMISSIONS.catalog_manager;
    for (const p of [
      P.PRODUCT_DELETE,
      P.CATEGORY_UPDATE,
      P.BRAND_CREATE,
      P.INVENTORY_UPDATE,
      P.MEDIA_UPLOAD,
    ]) {
      expect(cm).toContain(p);
    }
    expect(SYSTEM_ROLE_PERMISSIONS.order_manager).toContain(P.INVENTORY_READ);
    expect(SYSTEM_ROLE_PERMISSIONS.order_manager).not.toContain(P.INVENTORY_UPDATE);
    expect(
      SYSTEM_ROLE_PERMISSIONS.support.some((p) =>
        /^(product|category|brand|inventory|media):/.test(p),
      ),
    ).toBe(false);
  });
});

describe('catalogue schemas (Phase 3)', () => {
  it('toSlug strips accents and punctuation', () => {
    expect(toSlug('  Café Crème — 2 Pack! ')).toBe('cafe-creme-2-pack');
    expect(toSlug('!!!')).toBe('');
    expect(toSlug('x'.repeat(200))).toHaveLength(120);
  });

  it('money is an integer of minor units', () => {
    expect(ok(money, 1999)).toBe(true);
    expect(ok(money, 19.99)).toBe(false);
    expect(ok(money, -1)).toBe(false);
    expect(ok(money, '1999')).toBe(false);
  });

  it('category bodies are strict and need a slug source', () => {
    expect(ok(categoryCreateBody, { name: 'Shoes', parentId: null, seo: { title: 'x' } })).toBe(
      true,
    );
    expect(ok(categoryCreateBody, { name: 'Shoes', ancestors: [] })).toBe(false);
    expect(ok(categoryCreateBody, { name: '!!' })).toBe(false);
    expect(ok(categoryCreateBody, { name: '!!', slug: 'bangs' })).toBe(true);
    expect(ok(categoryUpdateBody, {})).toBe(false);
    expect(ok(categoryReorderBody, { parentId: null, categoryIds: [ID, ID] })).toBe(false);
  });

  it('brand websites must be http(s); empty clears', () => {
    expect(brandCreateBody.parse({ name: 'Acme', website: '' }).website).toBeNull();
    expect(ok(brandCreateBody, { name: 'Acme', website: 'javascript:alert(1)' })).toBe(false);
    expect(ok(brandCreateBody, { name: 'Acme', website: 'https://acme.example/about' })).toBe(true);
  });

  it('products: no server-owned fields, simple products have no options', () => {
    expect(ok(productCreateBody, { name: 'Tee', status: 'active' })).toBe(false);
    expect(ok(productCreateBody, { name: 'Tee', totalStock: 1 })).toBe(false);
    expect(
      ok(productCreateBody, {
        name: 'Tee',
        type: 'simple',
        options: [{ name: 'Size', values: ['M'] }],
      }),
    ).toBe(false);
    expect(ok(productUpdateBody, { status: 'archived' })).toBe(true);
    expect(ok(productListQuery, { sort: 'price' })).toBe(false);
    expect(productListQuery.parse({}).sort).toBe('-updatedAt');
  });

  it('options: names usable as keys, unique (ignoring case), at most 3', () => {
    expect(ok(productOptions, [{ name: 'Size', values: ['S', 'M'] }])).toBe(true);
    expect(ok(productOptions, [{ name: 'a.b', values: ['x'] }])).toBe(false);
    expect(ok(productOptions, [{ name: '$where', values: ['x'] }])).toBe(false);
    expect(ok(productOptions, [{ name: 'Size', values: ['M', 'm'] }])).toBe(false);
    const four = ['A', 'B', 'C', 'D'].map((name) => ({ name, values: ['x'] }));
    expect(ok(productOptions, four)).toBe(false);
  });

  it('variants: SKU normalised, compare-at above price, no stock field', () => {
    expect(variantCreateBody.parse({ sku: ' tee-m ', price: 100 }).sku).toBe('TEE-M');
    expect(ok(variantCreateBody, { sku: 'A', price: 100, compareAtPrice: 100 })).toBe(false);
    expect(ok(variantCreateBody, { sku: 'A', price: 100, stock: 3 })).toBe(false);
    expect(ok(variantUpdateBody, { stock: 3 })).toBe(false);
    expect(ok(variantUpdateBody, { initialStock: 3 })).toBe(false);
  });

  it('inventory adjustments: exactly one of delta/setTo, direction matches the reason', () => {
    const base = { productId: ID, variantId: ID };
    expect(ok(inventoryAdjustBody, { ...base, delta: 3, reason: 'restock' })).toBe(true);
    expect(ok(inventoryAdjustBody, { ...base, delta: -3, reason: 'restock' })).toBe(false);
    expect(ok(inventoryAdjustBody, { ...base, delta: 3, reason: 'lost' })).toBe(false);
    expect(ok(inventoryAdjustBody, { ...base, setTo: 0, reason: 'correction' })).toBe(true);
    expect(ok(inventoryAdjustBody, { ...base, reason: 'correction' })).toBe(false);
    expect(ok(inventoryAdjustBody, { ...base, delta: 1, setTo: 1, reason: 'correction' })).toBe(
      false,
    );
    expect(ok(inventoryAdjustBody, { ...base, delta: 1, reason: 'sale' })).toBe(false);
    expect(ok(idempotencyKey, crypto.randomUUID())).toBe(true);
    expect(ok(idempotencyKey, 'retry-1')).toBe(false);
    expect(ok(movementListQuery, { variantId: ID })).toBe(false);
  });
});
