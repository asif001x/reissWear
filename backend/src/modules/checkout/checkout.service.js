import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { AUDIT_ACTIONS, AUDIT_ACTOR_TYPES, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { INVENTORY_REASONS, VARIANT_STATUSES } from '@shop/shared/constants/catalogue';
import {
  CART_ISSUES,
  CHECKOUT_ISSUES,
  ORDER_ACTOR_TYPES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  shippingFee,
} from '@shop/shared/constants/commerce';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { MAX_ADDRESSES } from '@shop/shared/schemas/account';
import { logger } from '../../config/logger.js';
import { ApiError } from '../../lib/ApiError.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { sendOrderPlacedEmail } from '../notifications/notifications.service.js';
import { emptyCartInTransaction, loadCartForCheckout } from '../cart/cart.service.js';
import { lineImage, priceLines, toPricedLineResponse, variantLabel } from '../cart/cart.pricing.js';
import { Cart } from '../cart/cart.model.js';
import {
  InventoryMovement,
  MOVEMENT_REFERENCE_TYPES,
} from '../inventory/inventoryMovement.model.js';
import { Order } from '../orders/order.model.js';
import { toCustomerOrder } from '../orders/orders.dto.js';
import { GUEST_KEYS_MAX, newGuestKey } from '../orders/guestAccess.js';
import { generateOrderNumber } from '../orders/orders.number.js';
import { Product } from '../products/product.model.js';
import { addSales } from '../products/productSales.service.js';
import { availableMethods, toCheckoutPaymentMethod } from '../payments/paymentMethods.service.js';
import {
  isEmailVerificationRequired,
  isGuestCheckoutAllowed,
} from '../settings/settings.service.js';
import { methodsFor, toCheckoutShippingMethod } from '../shipping/shipping.service.js';
import { addAddress, getCheckoutCustomer } from '../users/users.service.js';
import { enforceOrderLimit } from './orderLimits.service.js';

/**
 * Checkout (Phase 6, docs/ARCHITECTURE.md §4.7). `quote` and `placeOrder` share `evaluate`, which
 * prices the customer's server cart from the live catalogue (cart.pricing), resolves the
 * address and the shipping method and computes the totals, so the summary the customer reviews
 * and the order that is charged are calculated the same way. Nothing the client sends is used
 * as a price, a total, a stock level or a fee.
 *
 * Totals: subtotal − discount + tax + shipping. There is no discount engine and no tax
 * configuration yet, so both are 0 (and stored as 0 in the order) until those features exist.
 */

const ADDRESS_FIELDS = [
  'fullName',
  'phone',
  'line1',
  'line2',
  'area',
  'city',
  'state',
  'postalCode',
  'country',
];

const snapshotAddress = (a) =>
  Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, a[f] === undefined ? null : a[f]]));

const issue = (code, message, extra = {}) => ({ code, message, ...extra });

const cartLines = (cart) =>
  (cart?.items ?? []).map((l) => ({
    _id: l._id,
    product: l.product,
    variantId: l.variantId,
    slug: l.slug,
    sku: l.sku,
    name: l.name,
    image: l.image,
    optionValues: l.optionValues,
    quantity: l.quantity,
    seenPrice: l.seenPrice,
  }));

/** A guest's contact details: the delivery address's name and phone, and the optional email. */
const guestCustomer = (input) => ({
  name: input.address?.fullName ?? '',
  email: input.email || null,
  phone: input.address?.phone ?? null,
  emailVerified: false,
  addressCount: 0,
  address: null,
});

/**
 * Everything checkout needs, computed on the server. `input.address`: `{ addressId }` (saved) or
 * the address fields (new). `input.shippingMethod`: a method code. A guest (`userId` null) has
 * no server cart: the bag lines come with the request (`input.items`) and the address is new.
 */
async function evaluate(userId, input, { session = null, cart: givenCart } = {}) {
  const guest = userId === null;
  const addressId = guest ? null : (input.address?.addressId ?? null);
  const [customer, cart] = guest
    ? [guestCustomer(input), null]
    : await Promise.all([
        getCheckoutCustomer(userId, addressId, { session }),
        givenCart !== undefined
          ? givenCart
          : Cart.findOne({ user: userId }).session(session).lean(),
      ]);
  const lines = guest
    ? input.items.map(({ slug, sku, quantity }) => ({ slug, sku, quantity }))
    : cartLines(cart);
  const priced = await priceLines(lines, { session });
  const issues = [];
  if (!priced.lines.length) issues.push(issue(CHECKOUT_ISSUES.CART_EMPTY, 'Your cart is empty.'));
  for (const p of priced.lines) {
    for (const i of p.issues) issues.push({ ...i, sku: p.variant?.sku ?? p.line.sku });
  }

  const address = input.address
    ? snapshotAddress(addressId ? customer.address : input.address)
    : null;
  if (!address) {
    issues.push(issue(CHECKOUT_ISSUES.ADDRESS_REQUIRED, 'Add a delivery address.'));
  }

  // Without an address yet, `input.country` (quotes only) lists that country's options.
  const country = address?.country ?? input.country ?? null;
  const methods = country ? await methodsFor(country, { session }) : [];
  let method = null;
  if (input.shippingMethod) {
    method = methods.find((m) => m.code === input.shippingMethod) ?? null;
    if (!method && address) {
      issues.push(
        issue(
          CHECKOUT_ISSUES.SHIPPING_METHOD_UNAVAILABLE,
          'This delivery option is not available for this address. Choose another.',
        ),
      );
    }
  }
  if (
    !method &&
    address &&
    !issues.some((i) => i.code === CHECKOUT_ISSUES.SHIPPING_METHOD_UNAVAILABLE)
  ) {
    issues.push(
      issue(
        CHECKOUT_ISSUES.SHIPPING_METHOD_REQUIRED,
        methods.length ? 'Choose a delivery option.' : 'We do not deliver to this country yet.',
      ),
    );
  }

  // Payment method (Phase 8): the choice, or cash on delivery when nothing was chosen.
  const paymentMethods = await availableMethods({ session });
  const paymentCode = input.paymentMethod ?? PAYMENT_METHODS.COD;
  const paymentMethod = paymentMethods.find((m) => m.code === paymentCode) ?? null;
  if (!paymentMethod) {
    issues.push(
      input.paymentMethod
        ? issue(
            CHECKOUT_ISSUES.PAYMENT_METHOD_UNAVAILABLE,
            'This payment method is not available. Choose another.',
          )
        : issue(CHECKOUT_ISSUES.PAYMENT_METHOD_REQUIRED, 'Choose a payment method.'),
    );
  }

  const subtotal = priced.subtotal;
  const shippingTotal = method ? shippingFee(method, subtotal) : null;
  const discountTotal = 0;
  const taxTotal = 0;
  const totals = {
    currency: priced.currency,
    subtotal,
    discountTotal,
    taxTotal,
    shippingTotal,
    grandTotal: shippingTotal === null ? null : subtotal - discountTotal + taxTotal + shippingTotal,
  };
  return {
    customer,
    cart,
    priced,
    address,
    methods,
    method,
    paymentMethods,
    paymentMethod,
    totals,
    issues,
  };
}

const toQuote = ({
  priced,
  address,
  methods,
  method,
  paymentMethods,
  paymentMethod,
  totals,
  issues,
}) => ({
  items: priced.lines.map(toPricedLineResponse),
  itemCount: priced.itemCount,
  address,
  shippingMethods: methods.map((m) => toCheckoutShippingMethod(m, priced.subtotal)),
  shippingMethod: method ? toCheckoutShippingMethod(method, priced.subtotal) : null,
  paymentMethods: paymentMethods.map(toCheckoutPaymentMethod),
  paymentMethod: paymentMethod ? toCheckoutPaymentMethod(paymentMethod) : null,
  totals,
  issues,
  canPlaceOrder: issues.length === 0,
});

/** POST /checkout/quote: the server-calculated summary. Writes nothing. */
export async function quote(userId, input) {
  return toQuote(await evaluate(userId, input));
}

/** POST /checkout/guest/quote: the same summary for a guest's bag lines. Writes nothing. */
export async function quoteGuest(input) {
  return toQuote(await evaluate(null, input));
}

// ---------------------------------------------------------------------------------------------
// Order placement

const fingerprint = (userId, body) =>
  createHash('sha256')
    .update(JSON.stringify([userId, body]))
    .digest('hex');

async function replay(order, expected) {
  if (order.requestFingerprint !== expected) {
    throw ApiError.conflict(
      ERROR_CODES.IDEMPOTENCY_CONFLICT,
      'This Idempotency-Key was already used for a different order',
    );
  }
  // A guest retrying gets a fresh key to the order created first (only hashes are stored).
  if (!order.user) {
    const { key, hash } = newGuestKey();
    await Order.updateOne(
      { _id: order._id, user: null },
      { $push: { guestKeyHashes: { $each: [hash], $slice: -GUEST_KEYS_MAX } } },
    );
    return { order: toCustomerOrder(order), replayed: true, guestKey: key };
  }
  return { order: toCustomerOrder(order), replayed: true };
}

/** Turns the first problem of a failed evaluation into the error the client acts on. */
function refusal(issues) {
  const details = issues.map((i) => ({
    path: i.sku ? `cart.${i.sku}` : 'body',
    message: i.message,
    code: i.code,
  }));
  const has = (...codes) => issues.find((i) => codes.includes(i.code));
  if (has(CHECKOUT_ISSUES.CART_EMPTY)) {
    return ApiError.conflict(ERROR_CODES.CART_EMPTY, 'Your cart is empty', details);
  }
  if (has(CART_ISSUES.UNAVAILABLE)) {
    return ApiError.conflict(
      ERROR_CODES.PRODUCT_UNAVAILABLE,
      'Some items are no longer available. Review your cart.',
      details,
    );
  }
  if (has(CART_ISSUES.OUT_OF_STOCK, CART_ISSUES.INSUFFICIENT_STOCK)) {
    return ApiError.conflict(
      ERROR_CODES.INSUFFICIENT_STOCK,
      'Some items do not have enough stock. Review your cart.',
      details,
    );
  }
  if (has(CART_ISSUES.PRICE_CHANGED)) {
    return ApiError.conflict(
      ERROR_CODES.CART_NEEDS_REVIEW,
      'Some prices have changed. Review your cart before placing the order.',
      details,
    );
  }
  const shippingProblem = has(
    CHECKOUT_ISSUES.SHIPPING_METHOD_REQUIRED,
    CHECKOUT_ISSUES.SHIPPING_METHOD_UNAVAILABLE,
  );
  if (
    !shippingProblem &&
    has(CHECKOUT_ISSUES.PAYMENT_METHOD_REQUIRED, CHECKOUT_ISSUES.PAYMENT_METHOD_UNAVAILABLE)
  ) {
    return ApiError.conflict(
      ERROR_CODES.PAYMENT_METHOD_UNAVAILABLE,
      'Choose a payment method that is available',
      details,
    );
  }
  return ApiError.conflict(
    ERROR_CODES.SHIPPING_METHOD_UNAVAILABLE,
    'Choose a delivery option that is available for this address',
    details,
  );
}

const insufficient = (sku) =>
  ApiError.conflict(
    ERROR_CODES.INSUFFICIENT_STOCK,
    'Some items do not have enough stock. Review your cart.',
    [{ path: `cart.${sku}`, message: 'Not enough stock', code: CART_ISSUES.INSUFFICIENT_STOCK }],
  );

/**
 * Takes the ordered units from stock: one conditional atomic update per line that only applies
 * while the variant is still sellable and has enough stock (it can never go below zero), and one
 * `inventoryMovements` row each (reason `sale`). Runs inside the order transaction: if any line
 * fails, nothing is deducted.
 */
async function deductStock(orderId, orderNumber, lines, session) {
  const movements = [];
  const now = new Date();
  for (const { product, variant, quantity } of lines) {
    const updated = await Product.findOneAndUpdate(
      {
        _id: product._id,
        deletedAt: null,
        variants: mongoose.trusted({
          $elemMatch: {
            _id: variant._id,
            status: VARIANT_STATUSES.ACTIVE,
            stock: { $gte: quantity },
          },
        }),
      },
      {
        $inc: { 'variants.$.stock': -quantity, totalStock: -quantity },
        $set: { 'variants.$.updatedAt': now },
      },
      { session, returnDocument: 'after', projection: { 'variants._id': 1, 'variants.stock': 1 } },
    );
    if (!updated) throw insufficient(variant.sku);
    movements.push({
      product: product._id,
      variantId: variant._id,
      sku: variant.sku,
      delta: -quantity,
      stockAfter: updated.variants.find((v) => v._id.equals(variant._id)).stock,
      reason: INVENTORY_REASONS.SALE,
      reference: { type: MOVEMENT_REFERENCE_TYPES.ORDER, id: orderId },
      actor: null,
      note: `Order ${orderNumber}`,
    });
  }
  await InventoryMovement.insertMany(movements, { session });
}

const MAX_NUMBER_ATTEMPTS = 3;

/**
 * POST /orders (docs/ARCHITECTURE.md §4.7). One transaction: re-evaluate the cart, check the
 * total the customer reviewed, deduct stock with movements, add the units to the products'
 * `soldCount`, create the order snapshot, empty the cart and write the audit entry. If anything fails, nothing is kept.
 *
 * Idempotency: the `Idempotency-Key` is stored on the order with a unique index per customer.
 * A retry (same key, same request) returns the order created first, with no second deduction,
 * movement, cart change or audit entry; the same key with a different request is refused.
 * Two concurrent requests with one key cannot both commit: the second conflicts on the
 * unique index (or on the cart) and then finds the first order.
 *
 * @param {{ id: string, accountType: string, email?: string }} principal from `authenticate`
 */
export function placeOrder(principal, body, idempotencyKey, context = null, client = null) {
  return place(principal, body, idempotencyKey, context, client);
}

/**
 * POST /orders/guest: the same placement without an account. The bag lines come with the
 * request; nothing is saved to an account. The response carries the order's private key
 * (`guestKey`, shown once; only its hash is stored). Guest checkout must be allowed in the
 * settings (403 GUEST_CHECKOUT_DISABLED otherwise).
 */
export function placeGuestOrder(body, idempotencyKey, context = null, client = null) {
  return place(null, body, idempotencyKey, context, client);
}

/**
 * `principal`: the signed-in customer, or null for a guest. `client`: the browser and IP
 * address for the order limit (`req.orderClient`), or null for no limit.
 */
async function place(principal, body, idempotencyKey, context, client) {
  const guest = principal === null;
  const userId = guest ? null : principal.id;
  const expected = fingerprint(userId ?? 'guest', body);
  const earlier = await Order.findOne({ user: userId, idempotencyKey }).lean();
  if (earlier) return replay(earlier, expected);

  for (let attempt = 1; ; attempt += 1) {
    let result;
    try {
      result = await inTransaction(async (session) => {
        const existing = await Order.findOne({ user: userId, idempotencyKey })
          .session(session)
          .lean();
        if (existing) return { existing };

        const cart = guest ? null : await loadCartForCheckout(userId, session);
        const state = await evaluate(userId, body, { session, cart: cart?.toObject() ?? null });
        if (guest && !(await isGuestCheckoutAllowed({ session }))) {
          throw ApiError.forbidden(
            ERROR_CODES.GUEST_CHECKOUT_DISABLED,
            'Sign in or create an account to place an order',
          );
        }
        if (
          !guest &&
          !state.customer.emailVerified &&
          (await isEmailVerificationRequired({ session }))
        ) {
          throw ApiError.forbidden(
            ERROR_CODES.EMAIL_NOT_VERIFIED,
            'Confirm your email address before placing an order',
          );
        }
        if (state.issues.length) throw refusal(state.issues);
        if (state.totals.grandTotal !== body.expectedTotal) {
          throw ApiError.conflict(
            ERROR_CODES.PRICE_CHANGED,
            'The order total has changed. Review the new total before placing the order.',
            [
              {
                path: 'body.expectedTotal',
                message: 'The total has changed',
                grandTotal: state.totals.grandTotal,
              },
            ],
          );
        }

        // Last check, counted with this order (rolled back with it if anything below fails).
        await enforceOrderLimit(client, { session });

        const orderId = new mongoose.Types.ObjectId();
        const orderNumber = generateOrderNumber();
        await deductStock(orderId, orderNumber, state.priced.lines, session);
        // Best-selling counts, in this transaction: a retry with the same key returns above.
        await addSales(state.priced.lines, session);

        const now = new Date();
        const { method } = state;
        const access = guest ? newGuestKey() : null;
        const [order] = await Order.create(
          [
            {
              _id: orderId,
              orderNumber,
              user: userId,
              customer: {
                name: state.customer.name,
                email: state.customer.email,
                phone: state.customer.phone ?? state.address.phone,
              },
              items: state.priced.lines.map(
                ({ product, variant, quantity, unitPrice, compareAtPrice, lineTotal }) => ({
                  product: product._id,
                  variantId: variant._id,
                  slug: product.slug,
                  sku: variant.sku,
                  name: product.name,
                  variantLabel: variantLabel(variant.optionValues),
                  optionValues: variant.optionValues,
                  image: lineImage(product, variant),
                  unitPrice,
                  compareAtPrice,
                  quantity,
                  lineTotal,
                }),
              ),
              shippingAddress: state.address,
              deliveryInstructions: body.deliveryInstructions ?? '',
              shippingMethod: {
                methodId: method._id,
                code: method.code,
                name: method.name,
                description: method.description ?? '',
                fee: state.totals.shippingTotal,
                estimatedDaysMin: method.estimatedDaysMin ?? null,
                estimatedDaysMax: method.estimatedDaysMax ?? null,
              },
              totals: state.totals,
              paymentMethod: state.paymentMethod.code,
              paymentDetails: {
                methodId: state.paymentMethod._id ?? null,
                kind: state.paymentMethod.kind,
                displayName: state.paymentMethod.displayName,
              },
              paymentStatus: PAYMENT_STATUSES.UNPAID,
              status: ORDER_STATUSES.PENDING,
              statusHistory: [
                {
                  from: null,
                  to: ORDER_STATUSES.PENDING,
                  actorType: guest ? ORDER_ACTOR_TYPES.GUEST : ORDER_ACTOR_TYPES.CUSTOMER,
                  actor: userId,
                  at: now,
                },
              ],
              customerNote: body.customerNote ?? '',
              placedAt: now,
              ...(access && { guestKeyHashes: [access.hash] }),
              idempotencyKey,
              requestFingerprint: expected,
            },
          ],
          { session },
        );
        if (cart) await emptyCartInTransaction(cart, session);
        await audit.record(
          {
            action: AUDIT_ACTIONS.ORDER_PLACED,
            // A guest has no account: recorded as anonymous.
            ...(guest ? { actorType: AUDIT_ACTOR_TYPES.ANONYMOUS } : { actor: principal }),
            targetType: AUDIT_TARGET_TYPES.ORDER,
            targetId: orderId,
            metadata: {
              orderNumber,
              lines: order.items.length,
              itemCount: state.priced.itemCount,
              grandTotal: state.totals.grandTotal,
              currency: state.totals.currency,
              shippingMethod: method.code,
              paymentMethod: state.paymentMethod.code,
              guest,
            },
            context,
          },
          { session },
        );
        return { created: order, customer: state.customer, guestKey: access?.key ?? null };
      });
    } catch (err) {
      if (err?.code === 11000 && err.keyPattern?.idempotencyKey) {
        const first = await Order.findOne({ user: userId, idempotencyKey }).lean();
        if (first) return replay(first, expected);
      }
      if (err?.code === 11000 && err.keyPattern?.orderNumber && attempt < MAX_NUMBER_ATTEMPTS) {
        continue;
      }
      throw err;
    }

    if (result.existing) return replay(result.existing, expected);
    // A new order only (a replay returned above): the confirmation goes out once, after the
    // commit, without delaying or failing the placement.
    sendOrderPlacedEmail(result.created.toObject());
    if (guest) {
      return { order: toCustomerOrder(result.created), replayed: false, guestKey: result.guestKey };
    }
    await saveAddressIfAsked(userId, body, result.customer);
    return { order: toCustomerOrder(result.created), replayed: false };
  }
}

/**
 * "Save this address" for a new address: added to the address book after the order committed.
 * Not part of the order: a full address book or a concurrent edit does not fail the order.
 */
async function saveAddressIfAsked(userId, body, customer) {
  if (!body.saveAddress || body.address.addressId) return;
  if (customer.addressCount >= MAX_ADDRESSES) return;
  try {
    await addAddress(userId, { ...body.address });
  } catch (err) {
    logger.warn(
      { event: 'checkout.address_not_saved', err: { name: err?.name, code: err?.code } },
      'Could not save the checkout address',
    );
  }
}
