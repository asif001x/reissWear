import mongoose from 'mongoose';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { CATALOGUE_LIMITS } from '@shop/shared/constants/catalogue';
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
import { Category } from './category.model.js';

/**
 * Category management (Phase 3, docs/API_DOCUMENTATION.md §10). Rules:
 * - at most CATEGORY_MAX_DEPTH levels; a category can never be its own parent or sit below one
 *   of its own subcategories (no cycles)
 * - moving or renaming a category rewrites its descendants' `ancestors` (and, when moved, the
 *   `categoryPath` of every product below it) in the same transaction
 * - a category with subcategories or products cannot be deleted
 * - every change and its audit entry are committed together (ADR-015)
 */

const { ObjectId } = mongoose.Types;
const MAX_DEPTH = CATALOGUE_LIMITS.CATEGORY_MAX_DEPTH;
const MAX_LEVEL = MAX_DEPTH - 1;

const entity = (id) => ({ entityType: MEDIA_ENTITY_TYPES.CATEGORY, entityId: id });
const target = (id) => ({ targetType: AUDIT_TARGET_TYPES.CATEGORY, targetId: id });

const notFound = () => ApiError.notFound(ERROR_CODES.CATEGORY_NOT_FOUND, 'Category not found');
const invalidParent = (message) =>
  new ApiError(422, ERROR_CODES.INVALID_CATEGORY_PARENT, message, [
    { path: 'body.parentId', message },
  ]);
const tooDeep = () =>
  invalidParent(`Categories can be at most ${MAX_DEPTH} levels deep (including subcategories)`);
const DUPLICATES = { slug: ['body.slug', 'This slug is already used by another category'] };

const plainAncestor = (c) => ({ _id: c._id, name: c.name, slug: c.slug });
const pathOf = (c) => [c._id, ...c.ancestors.map((a) => a._id)];

/** The only category shape returned by the admin API. */
export function toPublicCategory(category, { products = 0, children = 0 } = {}) {
  const ancestors = category.ancestors.map((a) => ({
    id: a._id.toString(),
    name: a.name,
    slug: a.slug,
  }));
  return {
    id: category._id.toString(),
    name: category.name,
    slug: category.slug,
    description: category.description ?? '',
    parent: ancestors.at(-1) ?? null,
    ancestors,
    level: category.level,
    image: toPublicImageRef(category.image),
    status: category.status,
    sortOrder: category.sortOrder,
    seo: { title: category.seo?.title ?? '', description: category.seo?.description ?? '' },
    productCount: products,
    childCount: children,
    createdBy: category.createdBy?.toString() ?? null,
    updatedBy: category.updatedBy?.toString() ?? null,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  };
}

/** For audit entries: the fields that matter, ids as strings. */
const snapshot = (c) => ({
  name: c.name,
  slug: c.slug,
  description: c.description,
  parentId: c.parent?.toString() ?? null,
  status: c.status,
  sortOrder: c.sortOrder,
  imageId: c.image?.media?.toString() ?? null,
  seo: { title: c.seo?.title ?? '', description: c.seo?.description ?? '' },
});

/** Products in each category's subtree, and direct children: `{ [id]: { products, children } }`. */
async function countsFor(ids, session = null) {
  const objectIds = ids.map((id) => new ObjectId(String(id)));
  const inIds = objectIds.length ? { $in: objectIds } : null;
  // Aggregation pipelines are built here from database ids (not subject to sanitizeFilter).
  const [products, children] = await Promise.all([
    Product.aggregate([
      { $match: { deletedAt: null, ...(inIds && { categoryPath: inIds }) } },
      { $unwind: '$categoryPath' },
      ...(inIds ? [{ $match: { categoryPath: inIds } }] : []),
      { $group: { _id: '$categoryPath', count: { $sum: 1 } } },
    ]).session(session),
    Category.aggregate([
      { $match: inIds ? { parent: inIds } : { parent: { $ne: null } } },
      { $group: { _id: '$parent', count: { $sum: 1 } } },
    ]).session(session),
  ]);
  const out = {};
  const slot = (id) => (out[id.toString()] ??= { products: 0, children: 0 });
  for (const row of products) slot(row._id).products = row.count;
  for (const row of children) slot(row._id).children = row.count;
  return out;
}

async function publicWithCounts(category, session = null) {
  const counts = await countsFor([category._id], session);
  return toPublicCategory(category, counts[category.id]);
}

/**
 * Loads a category that is about to gain a child (or a product) and bumps its
 * `assignmentVersion` in the caller's transaction. That write makes a concurrent delete of the
 * same category conflict (one transaction retries and then sees the other's result), so a
 * category can never be deleted while something is being attached to it.
 */
export async function lockCategoryForAssignment(categoryId, session, notFoundError) {
  const category = await Category.findOneAndUpdate(
    { _id: categoryId },
    { $inc: { assignmentVersion: 1 } },
    { session, returnDocument: 'after' },
  );
  if (!category) throw notFoundError;
  return category;
}

async function subtreeHeight(category, session) {
  const deepest = await Category.findOne({ 'ancestors._id': category._id }, { level: 1 })
    .sort({ level: -1 })
    .session(session)
    .lean();
  return deepest ? deepest.level - category.level : 0;
}

async function nextSortOrder(parentId, session) {
  const last = await Category.findOne({ parent: parentId }, { sortOrder: 1 })
    .sort({ sortOrder: -1 })
    .session(session)
    .lean();
  return last ? last.sortOrder + 1 : 0;
}

/**
 * After `category` moved or was renamed: rewrite every descendant's ancestors (and level), and,
 * if it moved, the `categoryPath` of the products in the whole subtree.
 */
async function refreshSubtree(category, oldLevel, { moved }, session) {
  const descendants = await Category.find({ 'ancestors._id': category._id }).session(session);
  const chain = [...category.ancestors.map(plainAncestor), plainAncestor(category)];
  const updated = descendants.map((d) => {
    const ancestors = [...chain, ...d.ancestors.slice(oldLevel + 1).map(plainAncestor)];
    return { _id: d._id, ancestors };
  });
  if (updated.length) {
    await Category.bulkWrite(
      updated.map(({ _id, ancestors }) => ({
        updateOne: {
          filter: { _id },
          update: { $set: { ancestors, level: ancestors.length } },
        },
      })),
      { session },
    );
  }
  if (moved) {
    const paths = [
      { _id: category._id, path: pathOf(category) },
      ...updated.map(({ _id, ancestors }) => ({
        _id,
        path: [_id, ...ancestors.map((a) => a._id)],
      })),
    ];
    await Product.bulkWrite(
      paths.map(({ _id, path }) => ({
        updateMany: { filter: { category: _id }, update: { $set: { categoryPath: path } } },
      })),
      { session },
    );
  }
  return updated.length;
}

/**
 * Admin list. Filters: q (name or slug contains), status, parentId (`root` = top level).
 * Ordered by level, then position, then name.
 */
export async function listCategories({ page, limit, q, status, parentId }) {
  const filter = {};
  if (status) filter.status = status;
  if (parentId) filter.parent = parentId === 'root' ? null : parentId;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: pattern }, { slug: pattern }];
  }
  const [categories, total] = await Promise.all([
    Category.find(filter)
      .sort({ level: 1, sortOrder: 1, name: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Category.countDocuments(filter),
  ]);
  const counts = await countsFor(categories.map((c) => c._id));
  return {
    categories: categories.map((c) => toPublicCategory(c, counts[c._id.toString()])),
    meta: paginationMeta({ page, limit, total }),
  };
}

/**
 * Every category as a nested tree (siblings by position, then name). Categories are a small,
 * bounded set (3 levels), so the admin tree and pickers load it in one request.
 */
export async function getCategoryTree() {
  const categories = await Category.find().sort({ level: 1, sortOrder: 1, name: 1, _id: 1 }).lean();
  const counts = await countsFor([]);
  const nodes = new Map(
    categories.map((c) => [
      c._id.toString(),
      { ...toPublicCategory(c, counts[c._id.toString()]), children: [] },
    ]),
  );
  const roots = [];
  for (const node of nodes.values()) {
    const parent = node.parent && nodes.get(node.parent.id);
    (parent ? parent.children : roots).push(node);
  }
  return { tree: roots, total: categories.length };
}

export async function getCategory(categoryId) {
  const category = await Category.findById(categoryId);
  if (!category) throw notFound();
  return publicWithCounts(category);
}

/** New category; without `sortOrder` it goes after its last sibling. */
export async function createCategory(actor, body, context = null) {
  try {
    const category = await inTransaction(async (session) => {
      const parent = body.parentId
        ? await lockCategoryForAssignment(
            body.parentId,
            session,
            invalidParent('The parent category does not exist'),
          )
        : null;
      const ancestors = parent
        ? [...parent.ancestors.map(plainAncestor), plainAncestor(parent)]
        : [];
      if (ancestors.length > MAX_LEVEL) throw tooDeep();
      const _id = new ObjectId();
      const image = body.imageId
        ? toImageRef(await attachMedia(body.imageId, entity(_id), { session }))
        : null;
      const [created] = await Category.create(
        [
          {
            _id,
            name: body.name,
            slug: body.slug ?? toSlug(body.name),
            description: body.description ?? '',
            parent: parent?._id ?? null,
            ancestors,
            level: ancestors.length,
            image,
            status: body.status,
            sortOrder: body.sortOrder ?? (await nextSortOrder(parent?._id ?? null, session)),
            seo: body.seo ?? {},
            createdBy: actor.id,
            updatedBy: actor.id,
          },
        ],
        { session },
      );
      await audit.record(
        {
          action: AUDIT_ACTIONS.CATEGORY_CREATED,
          actor,
          ...target(created._id),
          metadata: snapshot(created),
          context,
        },
        { session },
      );
      return created;
    });
    return toPublicCategory(category);
  } catch (err) {
    throw mapDuplicateKey(err, DUPLICATES);
  }
}

const SIMPLE_FIELDS = ['name', 'slug', 'description', 'status', 'sortOrder'];

/**
 * Partial update. A status change is audited as `category.status_changed`; every other change
 * as one `category.updated` entry with the changed fields before and after.
 */
export async function updateCategory(actor, categoryId, changes, context = null) {
  let result;
  try {
    result = await inTransaction(async (session) => {
      const current = await Category.findById(categoryId).session(session);
      if (!current) throw notFound();
      const before = snapshot(current);
      const oldLevel = current.level;
      const oldName = current.name;
      const oldSlug = current.slug;

      let moved = false;
      const nextParent = changes.parentId === undefined ? undefined : (changes.parentId ?? null);
      if (nextParent !== undefined && String(nextParent ?? '') !== String(current.parent ?? '')) {
        let ancestors = [];
        if (nextParent) {
          if (String(nextParent) === current.id) {
            throw invalidParent('A category cannot be its own parent');
          }
          const parent = await lockCategoryForAssignment(
            nextParent,
            session,
            invalidParent('The parent category does not exist'),
          );
          if (parent.ancestors.some((a) => a._id.equals(current._id))) {
            throw invalidParent('A category cannot be moved below one of its own subcategories');
          }
          ancestors = [...parent.ancestors.map(plainAncestor), plainAncestor(parent)];
        }
        if (ancestors.length + (await subtreeHeight(current, session)) > MAX_LEVEL) throw tooDeep();
        current.parent = nextParent;
        current.ancestors = ancestors;
        current.level = ancestors.length;
        // Joins the end of its new siblings unless a position was given.
        current.sortOrder = changes.sortOrder ?? (await nextSortOrder(nextParent, session));
        moved = true;
      }

      for (const field of SIMPLE_FIELDS) {
        if (changes[field] !== undefined && !(moved && field === 'sortOrder')) {
          current[field] = changes[field];
        }
      }
      if (changes.seo) current.seo = { ...snapshot(current).seo, ...changes.seo };

      const image = await replaceImage(current.image, changes.imageId, entity(current._id), {
        session,
        path: 'body.imageId',
      });
      if (image.changed) current.image = image.ref;

      const after = snapshot(current);
      const changed = Object.keys(after).filter(
        (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
      );
      if (!changed.length) return { category: current, released: null };

      current.updatedBy = actor.id;
      await current.save({ session });
      const renamed = current.name !== oldName || current.slug !== oldSlug;
      const descendants =
        moved || renamed ? await refreshSubtree(current, oldLevel, { moved }, session) : 0;

      if (changed.includes('status')) {
        await audit.record(
          {
            action: AUDIT_ACTIONS.CATEGORY_STATUS_CHANGED,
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
            action: AUDIT_ACTIONS.CATEGORY_UPDATED,
            actor,
            ...target(current._id),
            metadata: {
              slug: current.slug,
              changed: others,
              before: pick(before),
              after: pick(after),
              ...(descendants ? { descendantsUpdated: descendants } : {}),
            },
            context,
          },
          { session },
        );
      }
      return { category: current, released: image.released };
    });
  } catch (err) {
    throw mapDuplicateKey(err, DUPLICATES);
  }
  await removeUnusedMedia([result.released]);
  return publicWithCounts(result.category);
}

/** Only an empty category (no subcategories, no products, deleted ones excluded) is deleted. */
export async function deleteCategory(actor, categoryId, context = null) {
  const released = await inTransaction(async (session) => {
    // Written (not just read) so a concurrent assignment to this category conflicts with it.
    const category = await lockCategoryForAssignment(categoryId, session, notFound());
    const children = await Category.countDocuments({ parent: category._id }).session(session);
    if (children) {
      throw ApiError.conflict(
        ERROR_CODES.CATEGORY_HAS_CHILDREN,
        'This category has subcategories. Move or delete them first.',
        { childCount: children },
      );
    }
    const products = await Product.countDocuments({
      categoryPath: category._id,
      deletedAt: null,
    }).session(session);
    if (products) {
      throw ApiError.conflict(
        ERROR_CODES.CATEGORY_IN_USE,
        `${products} product${products === 1 ? '' : 's'} use this category. Move them to another category first.`,
        { productCount: products },
      );
    }
    await Category.deleteOne({ _id: category._id }, { session });
    if (category.image) await detachMedia(category.image.media, entity(category._id), { session });
    await audit.record(
      {
        action: AUDIT_ACTIONS.CATEGORY_DELETED,
        actor,
        ...target(category._id),
        metadata: snapshot(category),
        context,
      },
      { session },
    );
    return category.image?.media ?? null;
  });
  await removeUnusedMedia([released]);
}

/**
 * Sets the order of all children of one parent (`null` = top level). The list must contain each
 * of them exactly once, so a stale screen cannot silently drop a sibling.
 */
export async function reorderCategories(actor, { parentId, categoryIds }, context = null) {
  const siblings = await inTransaction(async (session) => {
    if (parentId && !(await Category.exists({ _id: parentId }).session(session))) {
      throw invalidParent('The parent category does not exist');
    }
    const current = await Category.find({ parent: parentId ?? null })
      .sort({ sortOrder: 1, name: 1, _id: 1 })
      .session(session);
    const requested = categoryIds.map((id) => id.toLowerCase());
    const existing = current.map((c) => c.id);
    if (requested.length !== existing.length || requested.some((id) => !existing.includes(id))) {
      const message = 'List every subcategory of this parent exactly once (reload and try again)';
      throw ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, message, [
        { path: 'body.categoryIds', message },
      ]);
    }
    const ops = requested
      .map((id, index) => ({ id, index }))
      .filter(({ id, index }) => current.find((c) => c.id === id).sortOrder !== index)
      .map(({ id, index }) => ({
        updateOne: {
          filter: { _id: id },
          update: { $set: { sortOrder: index, updatedBy: actor.id } },
        },
      }));
    if (ops.length) {
      await Category.bulkWrite(ops, { session });
      await audit.record(
        {
          action: AUDIT_ACTIONS.CATEGORY_REORDERED,
          actor,
          ...(parentId ? target(parentId) : {}),
          metadata: { parentId: parentId ?? null, before: existing, after: requested },
          context,
        },
        { session },
      );
    }
    return Category.find({ parent: parentId ?? null })
      .sort({ sortOrder: 1, name: 1, _id: 1 })
      .session(session);
  });
  const counts = await countsFor(siblings.map((c) => c._id));
  return siblings.map((c) => toPublicCategory(c, counts[c.id]));
}

/** For products: the category and its path, or `error` if it does not exist. */
export async function categoryForAssignment(categoryId, session, error) {
  const category = await lockCategoryForAssignment(categoryId, session, error);
  return { category, categoryPath: pathOf(category) };
}
