import mongoose from 'mongoose';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@shop/shared/constants/audit';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { logger } from '../../config/logger.js';
import { getStorage } from '../../integrations/storage/index.js';
import { ApiError } from '../../lib/ApiError.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { processImage } from './imageProcessing.js';
import { Media } from './media.model.js';

/**
 * Uploaded images (Phase 3). Lifecycle:
 * 1. `storeImage` checks and re-encodes the upload and writes it to the storage provider.
 * 2. A `media` document is created in a transaction (with the entity that uses it, if any).
 *    If that transaction fails, the stored file is deleted again (no orphaned files).
 * 3. Entities reference media by id; `attachMedia` / `detachMedia` keep `media.usage` in step,
 *    inside the entity's own transaction.
 * 4. After an entity stops using an image, `removeUnusedMedia` deletes the document and the file
 *    if nothing else uses it (atomic check, best effort for the file).
 */

const mediaNotFound = (path = 'body.imageId') =>
  new ApiError(404, ERROR_CODES.MEDIA_NOT_FOUND, 'The image was not found. Upload it again.', [
    { path, message: 'The image was not found. Upload it again.' },
  ]);

/** The only media shape returned to clients (no storage key or provider internals). */
export const toPublicMedia = (media) => ({
  id: media._id.toString(),
  url: media.url,
  mimeType: media.mimeType,
  sizeBytes: media.sizeBytes,
  width: media.width,
  height: media.height,
  originalName: media.originalName ?? null,
  createdAt: media.createdAt,
});

/** What categories and brands embed: `{ media, url, width, height }`. */
export const toImageRef = (media) => ({
  media: media._id,
  url: media.url,
  width: media.width,
  height: media.height,
});

/** An embedded image reference as clients see it, or null. */
export const toPublicImageRef = (ref) =>
  ref?.media
    ? { mediaId: ref.media.toString(), url: ref.url, width: ref.width, height: ref.height }
    : null;

/** Display name only: no directories, control characters or overlong names. */
function cleanFileName(name) {
  if (typeof name !== 'string') return null;
  const base = name
    .split(/[/\\]/)
    .pop()
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim();
  return base ? base.slice(0, 120) : null;
}

/**
 * Validates, re-encodes and stores an upload (multer `req.file`). Nothing is written to the
 * database here; pair it with `discardStoredFile` if the following transaction fails.
 */
export async function storeImage(file) {
  const image = await processImage(file?.buffer);
  const storage = getStorage();
  let saved;
  try {
    saved = await storage.save(image.buffer, { contentType: image.mimeType });
  } catch (err) {
    logger.error(
      { event: 'storage.save_failed', provider: storage.name, err: { name: err?.name } },
      'Could not store an uploaded image',
    );
    throw new ApiError(
      503,
      ERROR_CODES.STORAGE_UNAVAILABLE,
      'The image could not be stored. Please try again.',
    );
  }
  return {
    provider: storage.name,
    key: saved.key,
    url: saved.url,
    mimeType: image.mimeType,
    sizeBytes: image.sizeBytes,
    width: image.width,
    height: image.height,
    originalName: cleanFileName(file.originalname),
  };
}

/** Compensation for a stored file whose database write failed. Never throws. */
export async function discardStoredFile(stored) {
  try {
    await getStorage().remove(stored.key);
  } catch (err) {
    logger.warn(
      { event: 'storage.cleanup_failed', err: { name: err?.name } },
      'Could not delete an unused stored file',
    );
  }
}

/**
 * Stores `file`, then runs `fn(session, media)` in a transaction with a new media document
 * (`usage` = `[entity]` when given). If anything fails, the file is removed again.
 */
export async function withStoredImage(file, { actor, entity = null }, fn) {
  const stored = await storeImage(file);
  try {
    return await inTransaction(async (session) => {
      const [media] = await Media.create(
        [{ ...stored, uploadedBy: actor.id, usage: entity ? [entity] : [] }],
        { session },
      );
      return fn(session, media);
    });
  } catch (err) {
    await discardStoredFile(stored);
    throw err;
  }
}

/**
 * POST /admin/media: an image for a category or brand. It is unused until a category or brand
 * references it by id.
 */
export async function uploadImage(actor, file, context = null) {
  const media = await withStoredImage(file, { actor }, async (session, created) => {
    await audit.record(
      {
        action: AUDIT_ACTIONS.MEDIA_UPLOADED,
        actor,
        targetType: AUDIT_TARGET_TYPES.MEDIA,
        targetId: created._id,
        metadata: {
          url: created.url,
          mimeType: created.mimeType,
          sizeBytes: created.sizeBytes,
          width: created.width,
          height: created.height,
        },
        context,
      },
      { session },
    );
    return created;
  });
  return toPublicMedia(media);
}

/** Records that `entity` uses the image. 404 MEDIA_NOT_FOUND if it does not exist. */
export async function attachMedia(mediaId, entity, { session, path } = {}) {
  if (!mongoose.isValidObjectId(mediaId)) throw mediaNotFound(path);
  const media = await Media.findOneAndUpdate(
    { _id: mediaId },
    { $addToSet: { usage: entity } },
    { session, returnDocument: 'after' },
  );
  if (!media) throw mediaNotFound(path);
  return media;
}

/** `entity` no longer uses the image. */
export async function detachMedia(mediaId, entity, { session } = {}) {
  await Media.updateOne(
    { _id: mediaId },
    { $pull: { usage: { entityType: entity.entityType, entityId: entity.entityId } } },
    { session },
  );
}

/**
 * Replaces an entity's single image (category image, brand logo). `nextId`: undefined = keep,
 * null = remove, an id = use that image. Returns the new reference and the id of the image the
 * entity stopped using (pass it to `removeUnusedMedia` after the commit).
 */
export async function replaceImage(currentRef, nextId, entity, { session, path }) {
  const currentId = currentRef?.media?.toString() ?? null;
  if (nextId === undefined || nextId === currentId) {
    return { ref: currentRef ?? null, changed: false, released: null };
  }
  if (currentId) await detachMedia(currentId, entity, { session });
  const ref = nextId ? toImageRef(await attachMedia(nextId, entity, { session, path })) : null;
  return { ref, changed: true, released: currentId };
}

/**
 * After a commit: deletes each image nothing uses any more (the check and the delete are one
 * atomic operation), then its file. File deletion is best effort; a failure is logged and
 * leaves only an unreferenced file behind, never a dangling reference.
 */
export async function removeUnusedMedia(mediaIds) {
  for (const id of new Set(mediaIds.filter(Boolean).map(String))) {
    try {
      const media = await Media.findOneAndDelete({
        _id: id,
        usage: mongoose.trusted({ $size: 0 }),
      });
      if (media) await getStorage().remove(media.key);
    } catch (err) {
      logger.warn(
        { event: 'media.cleanup_failed', err: { name: err?.name } },
        'Could not remove an unused image',
      );
    }
  }
}
