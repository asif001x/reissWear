import mongoose from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { Brand } from '../../brands/brand.model.js';
import { Category } from '../../categories/category.model.js';
import { Product } from '../../products/product.model.js';
import { createTestApp } from '../../../../tests/helpers/testClient.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';

useTestDatabase();
const app = createTestApp();
const api = (path) => request(app).get(`/api/v1${path}`);

const oid = () => new mongoose.Types.ObjectId();
const image = (alt = 'Front') => ({
  media: oid(),
  url: `https://cdn.test.example/public/${'a'.repeat(32)}.webp`,
  alt,
  width: 800,
  height: 1000,
});
const variant = (sku, extra = {}) => ({ sku, price: 1000, stock: 10, status: 'active', ...extra });

let seq = 0;
async function category(name, { parent = null, status = 'active', sortOrder } = {}) {
  seq += 1;
  const ancestors = parent
    ? [...parent.ancestors, { _id: parent._id, name: parent.name, slug: parent.slug }]
    : [];
  return Category.create({
    name,
    slug: name.toLowerCase().replace(/\W+/g, '-'),
    parent: parent?._id ?? null,
    ancestors,
    level: ancestors.length,
    status,
    sortOrder: sortOrder ?? seq,
    image: { media: oid(), url: 'https://cdn.test.example/public/c.webp', width: 10, height: 10 },
  });
}

/** A product that passes every public rule unless `overrides` breaks one. */
async function product(name, cat, overrides = {}) {
  const { variants = [variant(`SKU-${name.toUpperCase().replace(/\W+/g, '-')}`)], ...rest } =
    overrides;
  const active = variants.filter((v) => v.status === 'active');
  return Product.create({
    name,
    slug: name.toLowerCase().replace(/\W+/g, '-'),
    status: 'active',
    category: cat._id,
    categoryPath: [cat._id, ...cat.ancestors.map((a) => a._id)],
    images: [image(), image('Back')],
    variants,
    minPrice: active.length ? Math.min(...active.map((v) => v.price)) : null,
    maxPrice: active.length ? Math.max(...active.map((v) => v.price)) : null,
    totalStock: variants.reduce((s, v) => s + v.stock, 0),
    publishedAt: new Date(Date.now() - seq * 1000),
    shortDescription: `${name} short`,
    description: `${name} long`,
    ...rest,
  });
}

let clothing, tops, hidden, hiddenChild, acme, offBrand;
beforeEach(async () => {
  await Product.syncIndexes();
  clothing = await category('Clothing');
  tops = await category('Tops', { parent: clothing });
  hidden = await category('Hidden', { status: 'inactive' });
  hiddenChild = await category('Hidden Child', { parent: hidden });
  acme = await Brand.create({ name: 'Acme', slug: 'acme', sortOrder: 1 });
  offBrand = await Brand.create({ name: 'Gone', slug: 'gone', status: 'inactive' });
});

const slugs = (res) => res.body.data.map((p) => p.slug);
const INTERNAL =
  /"_id"|"id":|costPrice|lowStockThreshold|createdBy|updatedBy|deletedAt|categoryPath|assignmentVersion|"media"|"status"|totalStock|"__v"/;

describe('public access', () => {
  it('needs no session and is read-only', async () => {
    await product('Tee', tops);
    const res = await api('/products');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    const write = await request(app)
      .post('/api/v1/products')
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'x' });
    expect(write.status).toBe(404);
  });
});

describe('GET /categories/tree and /categories/:slug', () => {
  it('returns only visible categories, nested, with public product counts', async () => {
    await product('Tee', tops);
    await product('Draft', tops, { status: 'draft' });
    const res = await api('/categories/tree');
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(2);
    expect(res.body.data.tree).toEqual([
      expect.objectContaining({
        name: 'Clothing',
        slug: 'clothing',
        productCount: 1,
        children: [
          expect.objectContaining({
            slug: 'tops',
            productCount: 1,
            ancestors: [{ name: 'Clothing', slug: 'clothing' }],
          }),
        ],
      }),
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(INTERNAL);
  });

  it('a category, its breadcrumbs and visible children; hidden ones are 404', async () => {
    const res = await api('/categories/clothing');
    expect(res.body.data.category).toMatchObject({
      name: 'Clothing',
      level: 0,
      children: [{ slug: 'tops' }],
    });
    expect((await api('/categories/tops')).body.data.category.ancestors).toEqual([
      { name: 'Clothing', slug: 'clothing' },
    ]);
    for (const slug of ['hidden', 'hidden-child', 'nope']) {
      const missing = await api(`/categories/${slug}`);
      expect(missing.status, slug).toBe(404);
      expect(missing.body.error.code).toBe('CATEGORY_NOT_FOUND');
    }
    expect((await api('/categories/Not%20A%20Slug')).status).toBe(400);
  });
});

describe('GET /brands and /brands/:slug', () => {
  it('lists active brands only, paginated, with public product counts', async () => {
    await Brand.create({ name: 'Bolt', slug: 'bolt', sortOrder: 2 });
    await product('Anvil', tops, { brand: acme._id });
    await product('Hidden Anvil', tops, { brand: acme._id, status: 'archived' });
    const res = await api('/brands?limit=1');
    expect(res.body.meta).toMatchObject({ total: 2, totalPages: 2 });
    expect(res.body.data).toEqual([
      expect.objectContaining({ name: 'Acme', slug: 'acme', productCount: 1 }),
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(INTERNAL);
    expect((await api('/brands/acme')).body.data.brand.slug).toBe('acme');
    expect((await api('/brands/gone')).body.error.code).toBe('BRAND_NOT_FOUND');
    expect((await api('/brands?sort=name')).status).toBe(400);
  });
});

describe('product visibility', () => {
  it('hides every product that breaks a publishing condition', async () => {
    await product('Visible Tee', tops);
    await product('Draft Tee', tops, { status: 'draft' });
    await product('Archived Tee', tops, { status: 'archived' });
    await product('Deleted Tee', tops, { deletedAt: new Date() });
    await product('Hidden Category Tee', hidden);
    await product('Hidden Parent Tee', hiddenChild);
    await product('Inactive Brand Tee', tops, { brand: offBrand._id });
    await product('No Image Tee', tops, { images: [] });
    await product('No Active Variant Tee', tops, {
      variants: [variant('NAV-1', { status: 'inactive' })],
    });
    await product('Free Tee', tops, { variants: [variant('FREE-1', { price: 0 })] });
    const res = await api('/products');
    expect(slugs(res)).toEqual(['visible-tee']);
    for (const slug of [
      'draft-tee',
      'deleted-tee',
      'hidden-parent-tee',
      'inactive-brand-tee',
      'no-image-tee',
      'no-active-variant-tee',
    ]) {
      const detail = await api(`/products/${slug}`);
      expect(detail.status, slug).toBe(404);
      expect(detail.body.error.code).toBe('PRODUCT_NOT_FOUND');
    }
  });

  it('a product disappears as soon as its category is deactivated', async () => {
    await product('Tee', tops);
    expect(slugs(await api('/products'))).toEqual(['tee']);
    await Category.updateOne({ _id: clothing._id }, { status: 'inactive' });
    expect(slugs(await api('/products'))).toEqual([]);
  });
});

describe('GET /products/:slug', () => {
  it('returns the public shape only: active variants, used options, no internal fields', async () => {
    const tee = await product('Hoodie', tops, {
      type: 'variable',
      brand: acme._id,
      options: [
        { name: 'Size', values: ['S', 'M', 'L'] },
        { name: 'Color', values: ['Red'] },
      ],
      variants: [
        variant('H-S', {
          optionValues: { Size: 'S', Color: 'Red' },
          price: 8800,
          compareAtPrice: 9900,
          costPrice: 4000,
          stock: 2,
          lowStockThreshold: 3,
        }),
        variant('H-M', { optionValues: { Size: 'M', Color: 'Red' }, price: 9200, stock: 0 }),
        variant('H-L', {
          optionValues: { Size: 'L', Color: 'Red' },
          price: 9500,
          status: 'inactive',
        }),
      ],
      seo: { title: 'Warm hoodie', description: '' },
    });
    await Product.updateOne(
      { _id: tee._id, 'variants.sku': 'H-S' },
      { $set: { 'variants.$.image': tee.images[1]._id } },
    );
    const res = await api('/products/hoodie');
    expect(res.status).toBe(200);
    const { product: p } = res.body.data;
    expect(p).toMatchObject({
      name: 'Hoodie',
      slug: 'hoodie',
      type: 'variable',
      description: 'Hoodie long',
      brand: { name: 'Acme', slug: 'acme' },
      category: { name: 'Tops', slug: 'tops', ancestors: [{ name: 'Clothing', slug: 'clothing' }] },
      price: 8800,
      maxPrice: 9200,
      compareAtPrice: 9900,
      inStock: true,
      quickAdd: null,
      options: [
        { name: 'Size', values: ['S', 'M'] },
        { name: 'Color', values: ['Red'] },
      ],
      seo: { title: 'Warm hoodie', description: 'Hoodie short' },
    });
    expect(p.images).toHaveLength(2);
    expect(p.variants).toEqual([
      {
        sku: 'H-S',
        optionValues: { Size: 'S', Color: 'Red' },
        price: 8800,
        compareAtPrice: 9900,
        availability: 'low_stock',
        stockLeft: 2,
        maxQuantity: 2,
        image: { url: tee.images[1].url, alt: 'Back', width: 800, height: 1000 },
      },
      expect.objectContaining({
        sku: 'H-M',
        availability: 'out_of_stock',
        stockLeft: null,
        maxQuantity: 0,
        image: null,
      }),
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(INTERNAL);
    expect(JSON.stringify(res.body)).not.toContain('H-L');
  });

  it('related products: same category, visible, without the product itself', async () => {
    await product('Tee A', tops);
    await product('Tee B', tops);
    await product('Tee C', tops, { status: 'draft' });
    await product('Jacket', clothing);
    const res = await api('/products/tee-a/related');
    expect(res.body.data.products.map((p) => p.slug)).toEqual(['tee-b']);
    expect((await api('/products/tee-c/related')).status).toBe(404);
  });
});

describe('GET /products: filters, sorting, pagination', () => {
  beforeEach(async () => {
    await product('Linen Shirt', tops, {
      variants: [variant('LIN-1', { price: 6000 })],
      isFeatured: true,
      brand: acme._id,
      tags: ['linen'],
    });
    await product('Wool Coat', clothing, {
      variants: [variant('WOOL-1', { price: 30000, stock: 0 })],
    });
    await product('Cotton Tee', tops, {
      type: 'variable',
      options: [{ name: 'Size', values: ['S', 'M'] }],
      variants: [
        variant('TEE-S', { optionValues: { Size: 'S' }, price: 2500, compareAtPrice: 3000 }),
        variant('TEE-M', { optionValues: { Size: 'M' }, price: 2800 }),
      ],
    });
  });

  it('category (subtree), brand, type, price range, stock, featured and on sale', async () => {
    expect(slugs(await api('/products?category=clothing&sort=name'))).toEqual([
      'cotton-tee',
      'linen-shirt',
      'wool-coat',
    ]);
    expect(slugs(await api('/products?category=tops&sort=name'))).toEqual([
      'cotton-tee',
      'linen-shirt',
    ]);
    expect(slugs(await api('/products?category=hidden'))).toEqual([]);
    expect(slugs(await api('/products?brand=acme'))).toEqual(['linen-shirt']);
    expect(slugs(await api('/products?brand=gone'))).toEqual([]);
    expect(slugs(await api('/products?type=variable'))).toEqual(['cotton-tee']);
    expect(slugs(await api('/products?minPrice=2000&maxPrice=7000&sort=price'))).toEqual([
      'cotton-tee',
      'linen-shirt',
    ]);
    expect(slugs(await api('/products?inStock=true&sort=name'))).toEqual([
      'cotton-tee',
      'linen-shirt',
    ]);
    expect(slugs(await api('/products?featured=true'))).toEqual(['linen-shirt']);
    expect(slugs(await api('/products?onSale=true'))).toEqual(['cotton-tee']);
    expect((await api('/products?onSale=false')).status).toBe(400);
  });

  it('sorts and paginates; cards carry price ranges, sale prices and quick add', async () => {
    expect(slugs(await api('/products?sort=price'))).toEqual([
      'cotton-tee',
      'linen-shirt',
      'wool-coat',
    ]);
    expect(slugs(await api('/products?sort=-price'))).toEqual([
      'wool-coat',
      'linen-shirt',
      'cotton-tee',
    ]);
    expect(slugs(await api('/products'))[0]).toBe('linen-shirt'); // featured first
    const page = await api('/products?sort=name&limit=2&page=2');
    expect(page.body.meta).toEqual({
      page: 2,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: false,
    });
    expect(page.body.data).toEqual([
      expect.objectContaining({ slug: 'wool-coat', inStock: false, quickAdd: null }),
    ]);
    const cards = (await api('/products?sort=price')).body.data;
    expect(cards[0]).toMatchObject({
      price: 2500,
      maxPrice: 2800,
      compareAtPrice: 3000,
      variantCount: 2,
      quickAdd: null,
    });
    expect(cards[1]).toMatchObject({
      quickAdd: { sku: 'LIN-1', maxQuantity: 10 },
      brand: { slug: 'acme' },
    });
    expect(cards[0]).not.toHaveProperty('description');
    expect(JSON.stringify(cards)).not.toMatch(INTERNAL);
  });

  it('searches names, tags and SKUs with relevance; only visible products', async () => {
    await product('Linen Draft', tops, { status: 'draft', tags: ['linen'] });
    expect(slugs(await api('/products?q=linen'))).toEqual(['linen-shirt']);
    expect(slugs(await api('/products?q=wool'))).toEqual(['wool-coat']);
    expect(slugs(await api('/products?q=TEE-M'))).toEqual(['cotton-tee']);
    expect(slugs(await api('/products?q=linen%20coat&sort=name'))).toEqual([
      'linen-shirt',
      'wool-coat',
    ]);
    const none = await api('/products?q=submarine');
    expect(none.status).toBe(200);
    expect(none.body).toMatchObject({ data: [], meta: { total: 0, totalPages: 0 } });
    // Regex characters are just text.
    expect((await api('/products?q=.*')).body.data).toEqual([]);
  });

  it('rejects invalid or injected parameters', async () => {
    for (const query of [
      'sort=-popularity',
      'sort=price;drop',
      'limit=49',
      'page=0',
      'minPrice=10.5',
      'minPrice=-1',
      'minPrice=500&maxPrice=100',
      'inStock=yes',
      'category=Not%20A%20Slug',
      'category[$ne]=x',
      'brand[$gt]=',
      'q=',
      `q=${'x'.repeat(101)}`,
      'status=draft',
      'includeDeleted=true',
    ]) {
      const res = await api(`/products?${query}`);
      expect(res.status, query).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect((await api('/products/Not%20A%20Slug')).status).toBe(400);
  });
});
