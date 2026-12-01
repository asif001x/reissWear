import mongoose from 'mongoose';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { Category } from '../../src/modules/categories/category.model.js';
import { Product } from '../../src/modules/products/product.model.js';
import { ShippingMethod } from '../../src/modules/shipping/shippingMethod.model.js';
import { signedInAccount } from './staff.js';

// TEST FIXTURES for cart, checkout and orders (Phases 5–7). Catalogue documents are inserted
// directly (the admin endpoints have their own tests) in a state that passes every public rule
// unless a test breaks one on purpose.

const oid = () => new mongoose.Types.ObjectId();
let seq = 0;

export async function testCategory(name = 'Tops', extra = {}) {
  seq += 1;
  return Category.create({
    name: `${name} ${seq}`,
    slug: `${name.toLowerCase()}-${seq}`,
    ancestors: [],
    level: 0,
    sortOrder: seq,
    ...extra,
  });
}

/**
 * A sellable product. `variants`: `[{ sku, price, stock, optionValues?, status? }]`.
 * Returns the Mongoose document.
 */
export async function sellableProduct({
  name = 'Organic Tee',
  slug,
  category,
  variants = [{ sku: 'TEE-1', price: 2500, stock: 10 }],
  ...extra
} = {}) {
  seq += 1;
  const cat = category ?? (await testCategory());
  const full = variants.map((v) => ({ status: 'active', ...v }));
  const active = full.filter((v) => v.status === 'active');
  return Product.create({
    name,
    slug: slug ?? `${name.toLowerCase().replace(/\W+/g, '-')}-${seq}`,
    status: 'active',
    type: full.length > 1 || full[0]?.optionValues ? 'variable' : 'simple',
    options: full[0]?.optionValues
      ? Object.keys(full[0].optionValues).map((option) => ({
          name: option,
          values: [...new Set(full.map((v) => v.optionValues[option]))],
        }))
      : [],
    category: cat._id,
    categoryPath: [cat._id],
    images: [
      {
        media: oid(),
        url: `https://cdn.test.example/public/${'a'.repeat(32)}.webp`,
        alt: `${name} front`,
        width: 8,
        height: 10,
      },
    ],
    variants: full,
    minPrice: Math.min(...active.map((v) => v.price)),
    maxPrice: Math.max(...active.map((v) => v.price)),
    totalStock: full.reduce((s, v) => s + v.stock, 0),
    publishedAt: new Date(),
    ...extra,
  });
}

export const shippingMethod = (extra = {}) =>
  ShippingMethod.create({
    code: 'standard',
    name: 'Standard delivery',
    description: '3–5 working days',
    fee: 500,
    freeOverAmount: null,
    countries: [],
    estimatedDaysMin: 3,
    estimatedDaysMax: 5,
    ...extra,
  });

export const signedInCustomer = (app, options = {}) =>
  signedInAccount(app, { accountType: ACCOUNT_TYPES.CUSTOMER, ...options });

export const newAddress = (extra = {}) => ({
  fullName: 'Ada Lovelace',
  phone: '+1 555 0100 200',
  line1: '12 Analytical Row',
  city: 'London',
  state: 'Greater London',
  postalCode: 'N1 9GU',
  country: 'GB',
  ...extra,
});

/** Current stock of one variant. */
export async function stockOf(productId, sku) {
  const product = await Product.findById(productId).lean();
  return product.variants.find((v) => v.sku === sku).stock;
}
