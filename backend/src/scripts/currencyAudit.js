import { ORDER_STATUSES, STORE_CURRENCY } from '@shop/shared/constants/commerce';
import { Cart } from '../modules/cart/cart.model.js';
import { Order } from '../modules/orders/order.model.js';
import { PaymentSubmission } from '../modules/payments/paymentSubmission.model.js';
import { Product } from '../modules/products/product.model.js';
import { ShippingMethod } from '../modules/shipping/shippingMethod.model.js';

const OPEN_ORDER_STATUSES = [
  ORDER_STATUSES.PENDING,
  ORDER_STATUSES.CONFIRMED,
  ORDER_STATUSES.PROCESSING,
];

/**
 * READ-ONLY audit of stored money before (and after) the store currency changes
 * (`npm run currency:audit -w backend`). It never writes.
 *
 * Two kinds of stored amounts:
 * - **Snapshotted with a currency:** orders (`totals.currency`) and payment submissions
 *   (`currency`). They are always shown in their own currency; an order placed in USD stays a
 *   USD order. Nothing converts them.
 * - **Without a currency:** product and variant prices (`price`, `compareAtPrice`,
 *   `costPrice`), shipping fees (`fee`, `freeOverAmount`) and cart `seenPrice`. They are read
 *   in the current store currency, so values entered while the store used USD (e.g. 3800 =
 *   $38) now read as ৳38. They must be reviewed and re-entered by staff; this script lists
 *   them so that nothing is reinterpreted silently.
 */
export async function currencyAudit() {
  const [orders, submissions, products, shipping, carts] = await Promise.all([
    Order.aggregate([
      {
        $group: {
          _id: '$totals.currency',
          orders: { $sum: 1 },
          grandTotal: { $sum: '$totals.grandTotal' },
          open: { $sum: { $cond: [{ $in: ['$status', OPEN_ORDER_STATUSES] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    PaymentSubmission.aggregate([
      { $group: { _id: { currency: '$currency', status: '$status' }, count: { $sum: 1 } } },
      { $sort: { '_id.currency': 1, '_id.status': 1 } },
    ]),
    Product.aggregate([
      { $match: { deletedAt: null } },
      { $unwind: '$variants' },
      {
        $group: {
          _id: null,
          products: { $addToSet: '$_id' },
          variants: { $sum: 1 },
          minPrice: { $min: '$variants.price' },
          maxPrice: { $max: '$variants.price' },
        },
      },
    ]),
    ShippingMethod.find({}, { code: 1, fee: 1, freeOverAmount: 1, status: 1 })
      .sort({ code: 1 })
      .lean(),
    Cart.aggregate([
      { $project: { lines: { $size: '$items' } } },
      { $group: { _id: null, carts: { $sum: 1 }, lines: { $sum: '$lines' } } },
    ]),
  ]);
  const catalogue = products[0];
  return {
    storeCurrency: STORE_CURRENCY,
    orders: orders.map((o) => ({
      currency: o._id ?? null,
      orders: o.orders,
      open: o.open,
      grandTotal: o.grandTotal,
      historical: o._id !== STORE_CURRENCY,
    })),
    submissions: submissions.map((s) => ({
      currency: s._id.currency ?? null,
      status: s._id.status,
      count: s.count,
    })),
    // Currency-less amounts, now read as STORE_CURRENCY minor units.
    unlabelled: {
      products: catalogue?.products.length ?? 0,
      variants: catalogue?.variants ?? 0,
      minVariantPrice: catalogue?.minPrice ?? null,
      maxVariantPrice: catalogue?.maxPrice ?? null,
      shippingMethods: shipping.map((m) => ({
        code: m.code,
        status: m.status,
        fee: m.fee,
        freeOverAmount: m.freeOverAmount ?? null,
      })),
      carts: carts[0]?.carts ?? 0,
      cartLines: carts[0]?.lines ?? 0,
    },
  };
}
