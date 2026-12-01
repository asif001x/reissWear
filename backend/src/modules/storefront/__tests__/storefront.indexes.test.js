import mongoose from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { Category } from '../../categories/category.model.js';
import { Product } from '../../products/product.model.js';
import { loadVisibility, publicProductFilter } from '../storefront.visibility.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';

useTestDatabase();

/** Every stage name in a winning plan. */
function stages(plan, out = []) {
  if (!plan || typeof plan !== 'object') return out;
  if (plan.stage) out.push(plan.stage);
  for (const value of Object.values(plan)) {
    if (Array.isArray(value)) value.forEach((v) => stages(v, out));
    else if (value && typeof value === 'object') stages(value, out);
  }
  return out;
}

const winning = async (query) =>
  stages((await query.explain('queryPlanner')).queryPlanner.winningPlan);

describe('storefront query plans', () => {
  beforeEach(async () => {
    await Product.syncIndexes();
    const category = await Category.create({ name: 'Tops', slug: 'tops' });
    const docs = Array.from({ length: 60 }, (_, i) => ({
      name: `Product ${i}`,
      slug: `product-${i}`,
      status: i % 3 ? 'active' : 'draft',
      category: category._id,
      categoryPath: [category._id],
      images: [
        { media: new mongoose.Types.ObjectId(), url: 'https://cdn.test.example/public/x.webp' },
      ],
      variants: [{ sku: `SKU-${i}`, price: 100 + i, stock: i, status: 'active' }],
      minPrice: 100 + i,
      maxPrice: 100 + i,
      isFeatured: i % 5 === 0,
      publishedAt: new Date(Date.now() - i * 1000),
    }));
    await Product.insertMany(docs);
  });

  it('the default listing, newest, price and best-selling sorts use an index, never a collection scan', async () => {
    const filter = publicProductFilter(await loadVisibility());
    for (const sort of [
      { isFeatured: -1, publishedAt: -1, _id: -1 },
      { publishedAt: -1, _id: -1 },
      { minPrice: 1, _id: 1 },
      { soldCount: -1, publishedAt: -1, _id: -1 },
    ]) {
      const plan = await winning(Product.find(filter).sort(sort).limit(12));
      expect(plan, JSON.stringify(sort)).toContain('IXSCAN');
      expect(plan).not.toContain('COLLSCAN');
    }
  });

  it('search uses the text index', async () => {
    const filter = publicProductFilter(await loadVisibility());
    filter.$text = mongoose.trusted({ $search: 'product' });
    const plan = await winning(Product.find(filter).limit(12));
    expect(plan).toContain('TEXT_MATCH');
    expect(plan).not.toContain('COLLSCAN');
  });
});
