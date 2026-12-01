import mongoose from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { Order } from '../order.model.js';
import { useTestDatabase } from '../../../../tests/helpers/testDb.js';

useTestDatabase();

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

const user = new mongoose.Types.ObjectId();

describe('order query plans', () => {
  beforeEach(async () => {
    await Order.syncIndexes();
    await Order.collection.insertMany(
      Array.from({ length: 40 }, (_, i) => ({
        orderNumber: `ORD-261129-${String(i).padStart(6, 'A')}`,
        user: i % 2 ? user : new mongoose.Types.ObjectId(),
        customer: { name: 'A', email: `c${i}@example.com` },
        status: i % 3 ? 'pending' : 'shipped',
        paymentStatus: 'unpaid',
        placedAt: new Date(Date.now() - i * 1000),
        idempotencyKey: `k${i}`,
      })),
    );
  });

  it('customer history, admin filters and searches use indexes', async () => {
    const queries = [
      Order.find({ user }).sort({ placedAt: -1, _id: -1 }),
      Order.find({ status: 'pending' }).sort({ placedAt: -1, _id: -1 }),
      Order.find({}).sort({ placedAt: -1, _id: -1 }),
      Order.find({ orderNumber: mongoose.trusted({ $regex: '^ORD-2611' }) }),
      Order.find({ 'customer.email': mongoose.trusted({ $regex: '^c1' }) }),
    ];
    for (const query of queries) {
      const plan = await winning(query.limit(20));
      expect(plan, JSON.stringify(query.getFilter())).toContain('IXSCAN');
      expect(plan).not.toContain('COLLSCAN');
    }
  });
});
