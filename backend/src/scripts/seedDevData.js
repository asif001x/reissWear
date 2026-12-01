import sharp from 'sharp';
import { z } from 'zod';
import { ACCOUNT_TYPES, SYSTEM_ROLES } from '@shop/shared/constants/roles';
import {
  brandCreateBody,
  categoryCreateBody,
  productCreateBody,
  variantCreateBody,
} from '@shop/shared/schemas/catalogue';
import { shippingMethodCreateBody } from '@shop/shared/schemas/commerce';
import { password as passwordSchema } from '@shop/shared/schemas/common';
import { hashPassword } from '../lib/password.js';
import { Brand } from '../modules/brands/brand.model.js';
import { createBrand } from '../modules/brands/brands.service.js';
import { Category } from '../modules/categories/category.model.js';
import { createCategory } from '../modules/categories/categories.service.js';
import { uploadImage } from '../modules/media/media.service.js';
import { Product } from '../modules/products/product.model.js';
import { addProductImage } from '../modules/products/productImages.service.js';
import { createProduct, updateProduct } from '../modules/products/products.service.js';
import { addVariant } from '../modules/products/variants.service.js';
import { getRoleForPrincipal, getSystemRoleId } from '../modules/roles/roles.service.js';
import { ShippingMethod } from '../modules/shipping/shippingMethod.model.js';
import { createMethod } from '../modules/shipping/shipping.service.js';
import {
  createStaffAccount,
  createVerifiedCustomerAccount,
  findActiveStaffWithRole,
  isEmailInUse,
} from '../modules/users/users.service.js';
import { SeedError } from './seedDatabase.js';

/**
 * LOCAL DEVELOPMENT DATA (`npm run seed:dev`, see scripts/seed-dev.js for the safety checks).
 *
 * Creates a small, fully sellable catalogue and the shipping methods checkout needs, so the
 * storefront, cart, checkout and admin order screens can be tried in a browser. Everything goes
 * through the same services as the admin API (publishing rules, opening-stock movements, image
 * re-encoding, audit entries with the super admin as actor), so the data is exactly what an
 * admin could have created by hand.
 *
 * - Additive and idempotent: an item whose slug, code or email already exists is skipped and
 *   reported as "existing". Nothing is updated or deleted, ever.
 * - Optional test accounts (only with SEED_DEV_PASSWORD): two verified customers and one staff
 *   account per non-admin system role, all on the reserved `.test` domain (never deliverable).
 *   The password is read from the environment and never printed.
 * - Requires `npm run seed` first (system roles and an active super admin).
 */

export const DEV_ACCOUNT_DOMAIN = 'example.test';

export const DEV_CATEGORIES = [
  // Top-level categories get an image: the home page only shows category tiles with one.
  { key: 'apparel', name: 'Apparel', slug: 'dev-apparel', color: '#3d5a80' },
  { key: 'tees', name: 'T-Shirts', slug: 'dev-t-shirts', parent: 'apparel' },
  { key: 'hoodies', name: 'Hoodies', slug: 'dev-hoodies', parent: 'apparel' },
  { key: 'accessories', name: 'Accessories', slug: 'dev-accessories', color: '#98614b' },
];

export const DEV_BRANDS = [{ key: 'northwind', name: 'Northwind Basics', slug: 'dev-northwind' }];

// Prices in BDT minor units (poisha: 125000 = ৳1,250). Stock levels cover the interesting
// cases: plenty, low (2), one left (for "last unit" and concurrency checks) and out of stock.
export const DEV_PRODUCTS = [
  {
    slug: 'dev-organic-cotton-tee',
    name: 'Organic Cotton Tee',
    category: 'tees',
    brand: 'northwind',
    featured: true,
    color: '#2f4858',
    shortDescription: 'A heavyweight tee in certified organic cotton.',
    options: [
      { name: 'Size', values: ['S', 'M', 'L'] },
      { name: 'Color', values: ['Black', 'White'] },
    ],
    variants: [
      {
        sku: 'DEV-TEE-BLK-S',
        optionValues: { Size: 'S', Color: 'Black' },
        price: 125000,
        stock: 12,
      },
      {
        sku: 'DEV-TEE-BLK-M',
        optionValues: { Size: 'M', Color: 'Black' },
        price: 125000,
        stock: 12,
      },
      {
        sku: 'DEV-TEE-BLK-L',
        optionValues: { Size: 'L', Color: 'Black' },
        price: 125000,
        stock: 2,
      },
      {
        sku: 'DEV-TEE-WHT-S',
        optionValues: { Size: 'S', Color: 'White' },
        price: 125000,
        stock: 8,
      },
      {
        sku: 'DEV-TEE-WHT-M',
        optionValues: { Size: 'M', Color: 'White' },
        price: 125000,
        stock: 0,
      },
      {
        sku: 'DEV-TEE-WHT-L',
        optionValues: { Size: 'L', Color: 'White' },
        price: 110000,
        compareAtPrice: 125000,
        stock: 6,
      },
    ],
  },
  {
    slug: 'dev-fleece-hoodie',
    name: 'Fleece Hoodie',
    category: 'hoodies',
    brand: 'northwind',
    featured: true,
    color: '#86626e',
    shortDescription: 'Brushed-back fleece with a lined hood.',
    options: [{ name: 'Size', values: ['M', 'L'] }],
    variants: [
      { sku: 'DEV-HOOD-M', optionValues: { Size: 'M' }, price: 295000, stock: 5 },
      { sku: 'DEV-HOOD-L', optionValues: { Size: 'L' }, price: 295000, stock: 5 },
    ],
  },
  {
    slug: 'dev-canvas-tote',
    name: 'Canvas Tote Bag',
    category: 'accessories',
    brand: 'northwind',
    color: '#c38d4f',
    shortDescription: 'A sturdy 12 oz canvas tote.',
    variants: [{ sku: 'DEV-TOTE', price: 90000, stock: 25 }],
  },
  {
    slug: 'dev-wool-beanie',
    name: 'Wool Beanie',
    category: 'accessories',
    color: '#4a7c59',
    shortDescription: 'Only one left: use it to try the last-unit and sold-out cases.',
    variants: [{ sku: 'DEV-BEANIE', price: 75000, stock: 1 }],
  },
  {
    // Stays a draft: it must never appear in the storefront, search or a cart.
    slug: 'dev-unreleased-jacket',
    name: 'Unreleased Jacket',
    category: 'apparel',
    color: '#555555',
    draft: true,
    shortDescription: 'Draft product: should be invisible in the storefront.',
    variants: [{ sku: 'DEV-JACKET', price: 600000, stock: 3 }],
  },
];

export const DEV_SHIPPING_METHODS = [
  {
    code: 'dev-standard',
    name: 'Standard delivery',
    description: '3–5 working days',
    fee: 6000,
    freeOverAmount: 300000,
    estimatedDaysMin: 3,
    estimatedDaysMax: 5,
    sortOrder: 1,
  },
  {
    code: 'dev-express',
    name: 'Express delivery',
    description: 'Next working day',
    fee: 15000,
    estimatedDaysMin: 1,
    estimatedDaysMax: 2,
    sortOrder: 2,
  },
  {
    code: 'dev-uk-courier',
    name: 'UK courier',
    description: 'Only offered for addresses in the United Kingdom',
    fee: 250000,
    countries: ['GB'],
    estimatedDaysMin: 2,
    estimatedDaysMax: 3,
    sortOrder: 3,
  },
];

const DEV_ADDRESS = {
  fullName: 'Ada Customer',
  phone: '+44 20 7946 0000',
  line1: '1 Test Street',
  line2: null,
  area: null,
  city: 'London',
  state: 'Greater London',
  postalCode: 'N1 9GU',
  country: 'GB',
  isDefault: true,
};

export const DEV_ACCOUNTS = [
  { email: `customer.a@${DEV_ACCOUNT_DOMAIN}`, name: 'Customer A', address: true },
  { email: `customer.b@${DEV_ACCOUNT_DOMAIN}`, name: 'Customer B' },
  {
    email: `catalog@${DEV_ACCOUNT_DOMAIN}`,
    name: 'Cat Manager',
    role: SYSTEM_ROLES.CATALOG_MANAGER,
  },
  {
    email: `orders@${DEV_ACCOUNT_DOMAIN}`,
    name: 'Order Manager',
    role: SYSTEM_ROLES.ORDER_MANAGER,
  },
  { email: `support@${DEV_ACCOUNT_DOMAIN}`, name: 'Support Agent', role: SYSTEM_ROLES.SUPPORT },
];

/** SEED_DEV_PASSWORD, validated with the registration password policy (message never echoes it). */
export function parseDevPassword(value) {
  if (!value) return null;
  const result = passwordSchema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues.map((i) => i.message).join('; ');
    throw new SeedError(`Invalid SEED_DEV_PASSWORD: ${issues}`);
  }
  return result.data;
}

/** The active super admin, shaped like an authenticated principal (the audit actor). */
async function superAdminActor() {
  const roleId = await getSystemRoleId(SYSTEM_ROLES.SUPER_ADMIN);
  const admin = roleId ? await findActiveStaffWithRole(roleId) : null;
  if (!admin) {
    throw new SeedError(
      'No active super admin exists. Run `npm run seed -w backend` first (system roles), then ' +
        'create the first super admin (npm run admin:bootstrap -w backend) and run seed:dev again.',
    );
  }
  const role = await getRoleForPrincipal(roleId);
  return {
    id: admin.id,
    email: admin.email,
    accountType: ACCOUNT_TYPES.STAFF,
    role: role.slug,
    permissions: role.permissions,
  };
}

/** A generated 800×1000 image (flat colour + name), as an upload would arrive. */
async function productImageFile(name, color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000">
    <rect width="100%" height="100%" fill="${color}"/>
    <text x="50%" y="50%" font-family="sans-serif" font-size="56" fill="#ffffff"
      text-anchor="middle" dominant-baseline="middle">${name.replace(/[<>&]/g, '')}</text>
  </svg>`;
  const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
  return { buffer, originalname: `${name.toLowerCase().replace(/\W+/g, '-')}.png` };
}

const parse = (schema, body) => schema.parse(body);

async function seedCategories(actor, report) {
  const ids = {};
  for (const c of DEV_CATEGORIES) {
    const found = await Category.findOne({ slug: c.slug }, { _id: 1 }).lean();
    if (found) {
      ids[c.key] = found._id.toString();
      report.existing.push(`category ${c.slug}`);
      continue;
    }
    const body = parse(categoryCreateBody, {
      name: c.name,
      slug: c.slug,
      status: 'active',
      ...(c.parent ? { parentId: ids[c.parent] } : {}),
      ...(c.color
        ? { imageId: (await uploadImage(actor, await productImageFile(c.name, c.color))).id }
        : {}),
    });
    ids[c.key] = (await createCategory(actor, body)).id;
    report.created.push(`category ${c.slug}`);
  }
  return ids;
}

async function seedBrands(actor, report) {
  const ids = {};
  for (const b of DEV_BRANDS) {
    const found = await Brand.findOne({ slug: b.slug }, { _id: 1 }).lean();
    if (found) {
      ids[b.key] = found._id.toString();
      report.existing.push(`brand ${b.slug}`);
      continue;
    }
    const body = parse(brandCreateBody, { name: b.name, slug: b.slug, status: 'active' });
    ids[b.key] = (await createBrand(actor, body)).id;
    report.created.push(`brand ${b.slug}`);
  }
  return ids;
}

async function seedProducts(actor, { categories, brands }, report) {
  for (const p of DEV_PRODUCTS) {
    if (await Product.exists({ slug: p.slug })) {
      report.existing.push(`product ${p.slug}`);
      continue;
    }
    const variable = Boolean(p.options);
    const created = await createProduct(
      actor,
      parse(productCreateBody, {
        name: p.name,
        slug: p.slug,
        type: variable ? 'variable' : 'simple',
        shortDescription: p.shortDescription,
        description: `${p.shortDescription} (Local development sample product.)`,
        categoryId: categories[p.category],
        ...(p.brand ? { brandId: brands[p.brand] } : {}),
        ...(variable ? { options: p.options } : {}),
        isFeatured: Boolean(p.featured),
      }),
    );
    await addProductImage(actor, created.id, await productImageFile(p.name, p.color), {
      alt: `${p.name} sample image`,
    });
    for (const v of p.variants) {
      const { stock, ...fields } = v;
      await addVariant(
        actor,
        created.id,
        parse(variantCreateBody, { ...fields, status: 'active', initialStock: stock }),
      );
    }
    if (!p.draft) await updateProduct(actor, created.id, { status: 'active' });
    report.created.push(`product ${p.slug}${p.draft ? ' (draft)' : ''}`);
  }
}

async function seedShipping(actor, report) {
  for (const m of DEV_SHIPPING_METHODS) {
    if (await ShippingMethod.exists({ code: m.code })) {
      report.existing.push(`shipping ${m.code}`);
      continue;
    }
    await createMethod(actor, parse(shippingMethodCreateBody, { ...m, status: 'active' }));
    report.created.push(`shipping ${m.code}`);
  }
}

async function seedAccounts(password, report) {
  const passwordHash = await hashPassword(password);
  for (const a of DEV_ACCOUNTS) {
    if (await isEmailInUse(a.email)) {
      report.existing.push(`account ${a.email}`);
      continue;
    }
    if (a.role) {
      const roleId = await getSystemRoleId(a.role);
      if (!roleId) throw new SeedError(`System role ${a.role} is missing; run npm run seed first`);
      await createStaffAccount({ name: a.name, email: a.email, passwordHash, roleId });
    } else {
      await createVerifiedCustomerAccount({
        name: a.name,
        email: a.email,
        passwordHash,
        addresses: a.address ? [DEV_ADDRESS] : [],
      });
    }
    report.created.push(`account ${a.email}${a.role ? ` (${a.role})` : ' (customer)'}`);
  }
}

/**
 * @param {{ password: string | null }} options validated SEED_DEV_PASSWORD (null: no accounts)
 * @returns {Promise<{ created: string[], existing: string[], accounts: boolean }>}
 */
export async function runDevSeed({ password }) {
  z.object({ password: z.string().nullable() }).parse({ password });
  const actor = await superAdminActor();
  const report = { created: [], existing: [], accounts: Boolean(password) };
  const categories = await seedCategories(actor, report);
  const brands = await seedBrands(actor, report);
  await seedProducts(actor, { categories, brands }, report);
  await seedShipping(actor, report);
  if (password) await seedAccounts(password, report);
  return report;
}
