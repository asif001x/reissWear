import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { SHIPPING_METHOD_STATUSES, shippingFee } from '@shop/shared/constants/commerce';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ApiError } from '../../lib/ApiError.js';
import { mapDuplicateKey } from '../../lib/duplicateKey.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { ShippingMethod } from './shippingMethod.model.js';

const target = (id) => ({ targetType: AUDIT_TARGET_TYPES.SHIPPING_METHOD, targetId: id });

const notFound = () =>
  ApiError.notFound(ERROR_CODES.SHIPPING_METHOD_NOT_FOUND, 'Shipping method not found');

const DUPLICATE = { code: ['body.code', 'Another shipping method already uses this code'] };

const FIELDS = [
  'code',
  'name',
  'description',
  'fee',
  'freeOverAmount',
  'countries',
  'estimatedDaysMin',
  'estimatedDaysMax',
  'status',
  'sortOrder',
];

/** Admin shape. */
export const toAdminShippingMethod = (m) => ({
  id: m._id.toString(),
  code: m.code,
  name: m.name,
  description: m.description ?? '',
  fee: m.fee,
  freeOverAmount: m.freeOverAmount ?? null,
  countries: [...(m.countries ?? [])],
  estimatedDaysMin: m.estimatedDaysMin ?? null,
  estimatedDaysMax: m.estimatedDaysMax ?? null,
  status: m.status,
  sortOrder: m.sortOrder ?? 0,
  createdAt: m.createdAt,
  updatedAt: m.updatedAt,
});

/** What a customer sees at checkout, with the fee for their subtotal. */
export const toCheckoutShippingMethod = (m, subtotal) => ({
  code: m.code,
  name: m.name,
  description: m.description ?? '',
  fee: shippingFee(m, subtotal),
  freeOverAmount: m.freeOverAmount ?? null,
  estimatedDaysMin: m.estimatedDaysMin ?? null,
  estimatedDaysMax: m.estimatedDaysMax ?? null,
});

/** Active methods that deliver to `country` (ISO alpha-2), cheapest first within sortOrder. */
export async function methodsFor(country, { session = null } = {}) {
  const methods = await ShippingMethod.find({ status: SHIPPING_METHOD_STATUSES.ACTIVE })
    .sort({ sortOrder: 1, fee: 1, _id: 1 })
    .session(session)
    .lean();
  return methods.filter((m) => !m.countries.length || m.countries.includes(country));
}

export async function listMethods() {
  const methods = await ShippingMethod.find({}).sort({ sortOrder: 1, name: 1, _id: 1 }).lean();
  return methods.map(toAdminShippingMethod);
}

const pick = (doc) => Object.fromEntries(FIELDS.map((f) => [f, doc[f] ?? null]));

const daysError = () => {
  const message = 'The latest estimate cannot be before the earliest';
  return ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, message, [
    { path: 'body.estimatedDaysMax', message },
  ]);
};

export async function createMethod(actor, body, context = null) {
  try {
    const created = await inTransaction(async (session) => {
      const [method] = await ShippingMethod.create(
        [{ ...body, createdBy: actor.id, updatedBy: actor.id }],
        { session },
      );
      await audit.record(
        {
          action: AUDIT_ACTIONS.SHIPPING_METHOD_CREATED,
          actor,
          ...target(method._id),
          metadata: { after: pick(method.toObject()) },
          context,
        },
        { session },
      );
      return method;
    });
    return toAdminShippingMethod(created);
  } catch (err) {
    throw mapDuplicateKey(err, DUPLICATE);
  }
}

export async function updateMethod(actor, methodId, changes, context = null) {
  try {
    const updated = await inTransaction(async (session) => {
      const method = await ShippingMethod.findById(methodId).session(session);
      if (!method) throw notFound();
      const before = pick(method.toObject());
      method.set(changes);
      const after = pick(method.toObject());
      const changed = FIELDS.filter((f) => JSON.stringify(before[f]) !== JSON.stringify(after[f]));
      if (!changed.length) return method;
      if (
        method.estimatedDaysMin !== null &&
        method.estimatedDaysMax !== null &&
        method.estimatedDaysMin > method.estimatedDaysMax
      ) {
        throw daysError();
      }
      method.updatedBy = actor.id;
      await method.save({ session });
      await audit.record(
        {
          action: AUDIT_ACTIONS.SHIPPING_METHOD_UPDATED,
          actor,
          ...target(method._id),
          metadata: {
            code: method.code,
            changed,
            before: Object.fromEntries(changed.map((f) => [f, before[f]])),
            after: Object.fromEntries(changed.map((f) => [f, after[f]])),
          },
          context,
        },
        { session },
      );
      return method;
    });
    return toAdminShippingMethod(updated);
  } catch (err) {
    throw mapDuplicateKey(err, DUPLICATE);
  }
}
