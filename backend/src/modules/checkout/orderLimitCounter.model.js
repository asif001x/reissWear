import mongoose from 'mongoose';

/**
 * Orders placed per browser or IP address (the order limit, `order_limits` setting). One
 * document per client: `key` is `device:` or `ip:` followed by a SHA-256 hash of the device id
 * or IP address (the raw values are not stored here). `hits` are the times orders were placed,
 * newest last, kept for at most a week. Written in the order's transaction, so only placed
 * orders count, and concurrent orders from one client conflict on this document instead of
 * both passing the check. Removed by MongoDB a week after the last order (TTL index).
 */
const orderLimitCounterSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    hits: { type: [Date], default: [] },
    expiresAt: { type: Date, required: true },
  },
  { collection: 'orderLimitCounters', versionKey: false },
);

orderLimitCounterSchema.index({ key: 1 }, { unique: true, name: 'key_unique' });
orderLimitCounterSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'expires_ttl' });

export const OrderLimitCounter = mongoose.model('OrderLimitCounter', orderLimitCounterSchema);
