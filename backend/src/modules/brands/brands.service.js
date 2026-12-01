import mongoose from 'mongoose';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { toSlug } from '@shop/shared/schemas/catalogue';
import { ApiError } from '../../lib/ApiError.js';
import { mapDuplicateKey } from '../../lib/duplicateKey.js';
import { escapeRegex } from '../../lib/escapeRegex.js';
import { paginationMeta } from '../../lib/pagination.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { MEDIA_ENTITY_TYPES } from '../media/media.model.js';
import {
  attachMedia,
  detachMedia,
  removeUnusedMedia,
  replaceImage,
  toImageRef,
  toPublicImageRef,
} from '../media/media.service.js';
import { Product } from '../products/product.model.js';
import { Brand } from './brand.model.js';

/**
 * Brand management (Phase 3). Names are unique ignoring case, slugs are unique, and a brand
 * used by any (non-deleted) product cannot be deleted. Every change is audited in its
 * transaction (ADR-015).
 */

const { ObjectId } = mongoose.Types;

const entity = (id) => ({ entityType: MEDIA_ENTITY_TYPES.BRAND, entityId: id });
const target = (id) => ({ targetType: AUDIT_TARGET_TYPES.BRAND, targetId: id });
const notFound = () => ApiError.notFound(ERROR_CODES.BRAND_NOT_FOUND, 'Brand not found');
const DUPLICATES = {
  slug: ['body.slug', 'This slug is already used by another brand'],
  name: ['body.name', 'A brand with this name already exists'],
};
const SORTS = {
  sortOrder: { sortOrder: 1, name: 1, _id: 1 },
  name: { name: 1, _id: 1 },
  '-createdAt': { createdAt: -1, _id: -1 },
};

/** The only brand shape returned by the admin API. */
export const toPublicBrand = (brand, productCount = 0) => ({
  id: brand._id.toString(),
  name: brand.name,
  slug: brand.slug,
  description: brand.description ?? '',
  website: brand.website ?? null,
  logo: toPublicImageRef(brand.logo),
  status: brand.status,
  sortOrder: brand.sortOrder,
  seo: { title: brand.seo?.title ?? '', description: brand.seo?.description ?? '' },
  productCount,
  createdBy: brand.createdBy?.toString() ?? null,
  updatedBy: brand.updatedBy?.toString() ?? null,
  createdAt: brand.createdAt,
  updatedAt: brand.updatedAt,
});

const snapshot = (b) => ({
  name: b.name,
  slug: b.slug,
  description: b.description,
  website: b.website ?? null,
  status: b.status,
  sortOrder: b.sortOrder,
  logoId: b.logo?.media?.toString() ?? null,
  seo: { title: b.seo?.title ?? '', description: b.seo?.description ?? '' },
});

async function productCounts(brandIds) {
  if (!brandIds.length) return {};
  const rows = await Product.aggregate([
    { $match: { deletedAt: null, brand: { $in: brandIds.map((id) => new ObjectId(String(id))) } } },
    { $group: { _id: '$brand', count: { $sum: 1 } } },
  ]);
  return Object.fromEntries(rows.map((r) => [r._id.toString(), r.count]));
}

/** Locks a brand for a product assignment (see categories.service `lockCategoryForAssignment`). */
export async function lockBrandForAssignment(brandId, session, notFoundError) {
  const brand = await Brand.findOneAndUpdate(
    { _id: brandId },
    { $inc: { assignmentVersion: 1 } },
    { session, returnDocument: 'after' },
  );
  if (!brand) throw notFoundError;
  return brand;
}

/** Filters: q (name or slug contains), status. Sort: position (default), name, newest. */
export async function listBrands({ page, limit, q, status, sort }) {
  const filter = {};
  if (status) filter.status = status;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: pattern }, { slug: pattern }];
  }
  const [brands, total] = await Promise.all([
    Brand.find(filter)
      .collation({ locale: 'en', strength: 2 })
      .sort(SORTS[sort] ?? SORTS.sortOrder)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Brand.countDocuments(filter),
  ]);
  const counts = await productCounts(brands.map((b) => b._id));
  return {
    brands: brands.map((b) => toPublicBrand(b, counts[b._id.toString()] ?? 0)),
    meta: paginationMeta({ page, limit, total }),
  };
}

export async function getBrand(brandId) {
  const brand = await Brand.findById(brandId);
  if (!brand) throw notFound();
  const counts = await productCounts([brand._id]);
  return toPublicBrand(brand, counts[brand.id] ?? 0);
}

export async function createBrand(actor, body, context = null) {
  try {
    const brand = await inTransaction(async (session) => {
      const _id = new ObjectId();
      const logo = body.logoId
        ? toImageRef(await attachMedia(body.logoId, entity(_id), { session, path: 'body.logoId' }))
        : null;
      const [created] = await Brand.create(
        [
          {
            _id,
            name: body.name,
            slug: body.slug ?? toSlug(body.name),
            description: body.description ?? '',
            website: body.website ?? null,
            logo,
            status: body.status,
            sortOrder: body.sortOrder ?? 0,
            seo: body.seo ?? {},
            createdBy: actor.id,
            updatedBy: actor.id,
          },
        ],
        { session },
      );
      await audit.record(
        {
          action: AUDIT_ACTIONS.BRAND_CREATED,
          actor,
          ...target(created._id),
          metadata: snapshot(created),
          context,
        },
        { session },
      );
      return created;
    });
    return toPublicBrand(brand);
  } catch (err) {
    throw mapDuplicateKey(err, DUPLICATES);
  }
}

const SIMPLE_FIELDS = ['name', 'slug', 'description', 'website', 'status', 'sortOrder'];

/** Partial update; status changes are audited as `brand.status_changed`. */
export async function updateBrand(actor, brandId, changes, context = null) {
  let result;
  try {
    result = await inTransaction(async (session) => {
      const current = await Brand.findById(brandId).session(session);
      if (!current) throw notFound();
      const before = snapshot(current);
      for (const field of SIMPLE_FIELDS) {
        if (changes[field] !== undefined) current[field] = changes[field];
      }
      if (changes.seo) current.seo = { ...before.seo, ...changes.seo };
      const logo = await replaceImage(current.logo, changes.logoId, entity(current._id), {
        session,
        path: 'body.logoId',
      });
      if (logo.changed) current.logo = logo.ref;

      const after = snapshot(current);
      const changed = Object.keys(after).filter(
        (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
      );
      if (!changed.length) return { brand: current, released: null };
      current.updatedBy = actor.id;
      await current.save({ session });

      if (changed.includes('status')) {
        await audit.record(
          {
            action: AUDIT_ACTIONS.BRAND_STATUS_CHANGED,
            actor,
            ...target(current._id),
            metadata: {
              slug: current.slug,
              before: { status: before.status },
              after: { status: after.status },
            },
            context,
          },
          { session },
        );
      }
      const others = changed.filter((key) => key !== 'status');
      if (others.length) {
        const pick = (source) => Object.fromEntries(others.map((key) => [key, source[key]]));
        await audit.record(
          {
            action: AUDIT_ACTIONS.BRAND_UPDATED,
            actor,
            ...target(current._id),
            metadata: {
              slug: current.slug,
              changed: others,
              before: pick(before),
              after: pick(after),
            },
            context,
          },
          { session },
        );
      }
      return { brand: current, released: logo.released };
    });
  } catch (err) {
    throw mapDuplicateKey(err, DUPLICATES);
  }
  await removeUnusedMedia([result.released]);
  const counts = await productCounts([result.brand._id]);
  return toPublicBrand(result.brand, counts[result.brand.id] ?? 0);
}

/** Refused while any non-deleted product uses the brand. */
export async function deleteBrand(actor, brandId, context = null) {
  const released = await inTransaction(async (session) => {
    const brand = await lockBrandForAssignment(brandId, session, notFound());
    const products = await Product.countDocuments({ brand: brand._id, deletedAt: null }).session(
      session,
    );
    if (products) {
      throw ApiError.conflict(
        ERROR_CODES.BRAND_IN_USE,
        `${products} product${products === 1 ? '' : 's'} use this brand. Change their brand first.`,
        { productCount: products },
      );
    }
    await Brand.deleteOne({ _id: brand._id }, { session });
    if (brand.logo) await detachMedia(brand.logo.media, entity(brand._id), { session });
    await audit.record(
      {
        action: AUDIT_ACTIONS.BRAND_DELETED,
        actor,
        ...target(brand._id),
        metadata: snapshot(brand),
        context,
      },
      { session },
    );
    return brand.logo?.media ?? null;
  });
  await removeUnusedMedia([released]);
}
