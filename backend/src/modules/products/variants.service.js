import mongoose from 'mongoose';
import { AUDIT_ACTIONS } from '@shop/shared/constants/audit';
import {
  CATALOGUE_LIMITS,
  INVENTORY_REASONS,
  PRODUCT_TYPES,
} from '@shop/shared/constants/catalogue';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { PERMISSIONS } from '@shop/shared/constants/permissions';
import { hasPermission } from '@shop/shared/constants/roles';
import { ApiError } from '../../lib/ApiError.js';
import { mapDuplicateKey } from '../../lib/duplicateKey.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import {
  InventoryMovement,
  MOVEMENT_REFERENCE_TYPES,
} from '../inventory/inventoryMovement.model.js';
import {
  PRODUCT_DUPLICATES,
  assertPublishableIfActive,
  findProduct,
  optionValuesProblem,
  productTarget,
  publicProduct,
  refreshDerived,
  stateConflict,
  toPublicVariant,
} from './products.service.js';

/**
 * Variants (embedded in the product, ADR-005). A variant's stock is never edited here: opening
 * stock is recorded as an `initial` inventory movement, later changes go through
 * inventory.service. A variant can only be removed once its stock is zero, so stock never
 * disappears without a movement explaining it.
 */

const variantNotFound = () => ApiError.notFound(ERROR_CODES.VARIANT_NOT_FOUND, 'Variant not found');

const fieldError = (status, code, field, message) =>
  new ApiError(status, code, message, [{ path: `body.${field}`, message }]);

const valuesOf = (variant) =>
  variant.optionValues instanceof Map
    ? Object.fromEntries(variant.optionValues)
    : { ...(variant.optionValues ?? {}) };

const combinationKey = (options, values) => options.map((o) => values[o.name]).join('\u0000');

/** Option values valid for the product, unique among its variants (`self` excluded). */
function assertOptionValues(product, values, self = null) {
  if (product.type === PRODUCT_TYPES.SIMPLE) {
    if (Object.keys(values).length) {
      throw fieldError(
        422,
        ERROR_CODES.VARIANT_OPTIONS_INVALID,
        'optionValues',
        'Simple products have no options',
      );
    }
    return;
  }
  if (!product.options.length) {
    throw fieldError(
      422,
      ERROR_CODES.VARIANT_OPTIONS_INVALID,
      'optionValues',
      'Add the product options (e.g. Size) before adding variants',
    );
  }
  const problem = optionValuesProblem(product.options, values);
  if (problem) throw fieldError(422, ERROR_CODES.VARIANT_OPTIONS_INVALID, 'optionValues', problem);
  const key = combinationKey(product.options, values);
  const taken = product.variants.some(
    (v) => v !== self && combinationKey(product.options, valuesOf(v)) === key,
  );
  if (taken) {
    throw fieldError(
      409,
      ERROR_CODES.DUPLICATE_RESOURCE,
      'optionValues',
      'Another variant already has these option values',
    );
  }
}

function assertSkuFree(product, sku, self = null) {
  if (product.variants.some((v) => v !== self && v.sku === sku)) {
    throw fieldError(
      409,
      ERROR_CODES.DUPLICATE_RESOURCE,
      'sku',
      'Another variant of this product has this SKU',
    );
  }
}

function assertImage(product, imageId) {
  if (imageId && !product.images.some((img) => img._id.equals(imageId))) {
    throw fieldError(
      404,
      ERROR_CODES.IMAGE_NOT_FOUND,
      'imageId',
      'Choose one of the product images',
    );
  }
}

const variantAudit = (v) => ({
  variantId: v._id.toString(),
  sku: v.sku,
  optionValues: valuesOf(v),
  price: v.price,
  compareAtPrice: v.compareAtPrice ?? null,
  costPrice: v.costPrice ?? null,
  lowStockThreshold: v.lowStockThreshold ?? null,
  imageId: v.image?.toString() ?? null,
  status: v.status,
});

/**
 * Adds a variant. `initialStock` (opening stock) needs `inventory:update` as well and is
 * recorded as an inventory movement in the same transaction.
 */
export async function addVariant(actor, productId, body, context = null) {
  const initialStock = body.initialStock ?? 0;
  if (initialStock > 0 && !hasPermission(actor, PERMISSIONS.INVENTORY_UPDATE)) {
    throw ApiError.forbidden(
      ERROR_CODES.FORBIDDEN,
      'Setting opening stock needs the Inventory: Edit permission',
    );
  }
  try {
    const { product, variantId } = await inTransaction(async (session) => {
      const product = await findProduct(productId, session);
      if (product.type === PRODUCT_TYPES.SIMPLE && product.variants.length >= 1) {
        throw stateConflict('A simple product has exactly one variant. Edit it instead.');
      }
      if (product.variants.length >= CATALOGUE_LIMITS.PRODUCT_MAX_VARIANTS) {
        throw ApiError.conflict(
          ERROR_CODES.CATALOGUE_LIMIT_REACHED,
          `A product can have at most ${CATALOGUE_LIMITS.PRODUCT_MAX_VARIANTS} variants`,
        );
      }
      const optionValues = body.optionValues ?? {};
      assertOptionValues(product, optionValues);
      assertSkuFree(product, body.sku);
      assertImage(product, body.imageId);

      const _id = new mongoose.Types.ObjectId();
      product.variants.push({
        _id,
        sku: body.sku,
        optionValues,
        price: body.price,
        compareAtPrice: body.compareAtPrice ?? null,
        costPrice: body.costPrice ?? null,
        lowStockThreshold: body.lowStockThreshold ?? null,
        image: body.imageId ?? null,
        status: body.status,
        stock: initialStock,
      });
      refreshDerived(product);
      await assertPublishableIfActive(product, session);
      product.updatedBy = actor.id;
      await product.save({ session });

      const variant = product.variants.id(_id);
      if (initialStock > 0) {
        await InventoryMovement.create(
          [
            {
              product: product._id,
              variantId: _id,
              sku: variant.sku,
              delta: initialStock,
              stockAfter: initialStock,
              reason: INVENTORY_REASONS.INITIAL,
              reference: { type: MOVEMENT_REFERENCE_TYPES.VARIANT, id: _id },
              actor: actor.id,
              note: 'Opening stock',
            },
          ],
          { session },
        );
      }
      await audit.record(
        {
          action: AUDIT_ACTIONS.PRODUCT_VARIANT_ADDED,
          actor,
          ...productTarget(product._id),
          metadata: { slug: product.slug, ...variantAudit(variant), initialStock },
          context,
        },
        { session },
      );
      return { product, variantId: _id };
    });
    return {
      product: await publicProduct(product),
      variant: toPublicVariant(product.variants.id(variantId)),
    };
  } catch (err) {
    throw mapDuplicateKey(err, PRODUCT_DUPLICATES);
  }
}

const UPDATABLE = {
  sku: 'sku',
  price: 'price',
  compareAtPrice: 'compareAtPrice',
  costPrice: 'costPrice',
  lowStockThreshold: 'lowStockThreshold',
  status: 'status',
  imageId: 'image',
};

/** Everything but stock. The compare-at price must stay above the price. */
export async function updateVariant(actor, productId, variantId, changes, context = null) {
  try {
    const { product, variant } = await inTransaction(async (session) => {
      const product = await findProduct(productId, session);
      const variant = product.variants.id(variantId);
      if (!variant) throw variantNotFound();
      const before = variantAudit(variant);

      if (changes.optionValues !== undefined) {
        assertOptionValues(product, changes.optionValues, variant);
        variant.optionValues = changes.optionValues;
      }
      if (changes.sku !== undefined) assertSkuFree(product, changes.sku, variant);
      if (changes.imageId !== undefined) assertImage(product, changes.imageId);
      for (const [field, path] of Object.entries(UPDATABLE)) {
        if (changes[field] !== undefined) variant[path] = changes[field];
      }
      if (variant.compareAtPrice !== null && variant.compareAtPrice <= variant.price) {
        throw fieldError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          'compareAtPrice',
          'The compare-at price must be higher than the price',
        );
      }

      const after = variantAudit(variant);
      const changed = Object.keys(after).filter(
        (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
      );
      if (!changed.length) return { product, variant };

      refreshDerived(product);
      await assertPublishableIfActive(product, session);
      product.updatedBy = actor.id;
      await product.save({ session });
      const pick = (source) => Object.fromEntries(changed.map((key) => [key, source[key]]));
      await audit.record(
        {
          action: AUDIT_ACTIONS.PRODUCT_VARIANT_UPDATED,
          actor,
          ...productTarget(product._id),
          metadata: {
            slug: product.slug,
            variantId: variant._id.toString(),
            sku: variant.sku,
            changed,
            before: pick(before),
            after: pick(after),
          },
          context,
        },
        { session },
      );
      return { product, variant };
    });
    return { product: await publicProduct(product), variant: toPublicVariant(variant) };
  } catch (err) {
    throw mapDuplicateKey(err, PRODUCT_DUPLICATES);
  }
}

/** Only a variant without stock; an active product must keep an active variant. */
export async function removeVariant(actor, productId, variantId, context = null) {
  const product = await inTransaction(async (session) => {
    const product = await findProduct(productId, session);
    const variant = product.variants.id(variantId);
    if (!variant) throw variantNotFound();
    if (variant.stock > 0) {
      throw ApiError.conflict(
        ERROR_CODES.VARIANT_HAS_STOCK,
        `This variant still has ${variant.stock} in stock. Adjust its stock to zero (with a reason) before removing it.`,
        { stock: variant.stock },
      );
    }
    const removed = variantAudit(variant);
    product.variants.pull(variant._id);
    refreshDerived(product);
    await assertPublishableIfActive(product, session);
    product.updatedBy = actor.id;
    await product.save({ session });
    await audit.record(
      {
        action: AUDIT_ACTIONS.PRODUCT_VARIANT_REMOVED,
        actor,
        ...productTarget(product._id),
        metadata: { slug: product.slug, ...removed },
        context,
      },
      { session },
    );
    return product;
  });
  return { product: await publicProduct(product) };
}
