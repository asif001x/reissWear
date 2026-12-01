import { AUDIT_ACTIONS } from '@shop/shared/constants/audit';
import { CATALOGUE_LIMITS } from '@shop/shared/constants/catalogue';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ApiError } from '../../lib/ApiError.js';
import { inTransaction } from '../../lib/transaction.js';
import * as audit from '../audit/audit.service.js';
import { MEDIA_ENTITY_TYPES } from '../media/media.model.js';
import { detachMedia, removeUnusedMedia, withStoredImage } from '../media/media.service.js';
import {
  assertPublishableIfActive,
  findProduct,
  productTarget,
  publicProduct,
  toPublicImage,
} from './products.service.js';

/**
 * Product gallery (Phase 3). Array order is display order and the first image is the primary
 * one. Each upload creates its own media document, used by this product only; removing the
 * image from the product deletes the file once nothing references it.
 */

const MAX = CATALOGUE_LIMITS.PRODUCT_MAX_IMAGES;
const entity = (productId) => ({ entityType: MEDIA_ENTITY_TYPES.PRODUCT, entityId: productId });

const imageNotFound = () => ApiError.notFound(ERROR_CODES.IMAGE_NOT_FOUND, 'Image not found');
const limitReached = () =>
  ApiError.conflict(
    ERROR_CODES.CATALOGUE_LIMIT_REACHED,
    `A product can have at most ${MAX} images. Remove one first.`,
  );

/**
 * Stores the upload and appends it to the gallery. The limit is checked before anything is
 * stored and again inside the transaction (parallel uploads); if the transaction fails, the
 * stored file is deleted.
 */
export async function addProductImage(actor, productId, file, { alt = '' } = {}, context = null) {
  if ((await findProduct(productId)).images.length >= MAX) throw limitReached();
  const product = await withStoredImage(
    file,
    { actor, entity: entity(productId) },
    async (session, media) => {
      const current = await findProduct(productId, session);
      if (current.images.length >= MAX) throw limitReached();
      current.images.push({
        media: media._id,
        url: media.url,
        alt,
        width: media.width,
        height: media.height,
      });
      current.updatedBy = actor.id;
      await current.save({ session });
      const image = current.images.at(-1);
      await audit.record(
        {
          action: AUDIT_ACTIONS.PRODUCT_IMAGE_ADDED,
          actor,
          ...productTarget(current._id),
          metadata: {
            slug: current.slug,
            imageId: image._id.toString(),
            mediaId: media._id.toString(),
            url: media.url,
            alt,
            position: current.images.length,
            sizeBytes: media.sizeBytes,
            width: media.width,
            height: media.height,
          },
          context,
        },
        { session },
      );
      return current;
    },
  );
  return {
    product: await publicProduct(product),
    image: toPublicImage(product.images.at(-1)),
  };
}

export async function updateProductImage(actor, productId, imageId, { alt }, context = null) {
  const product = await inTransaction(async (session) => {
    const current = await findProduct(productId, session);
    const image = current.images.id(imageId);
    if (!image) throw imageNotFound();
    if (image.alt === alt) return current;
    const before = image.alt;
    image.alt = alt;
    current.updatedBy = actor.id;
    await current.save({ session });
    await audit.record(
      {
        action: AUDIT_ACTIONS.PRODUCT_IMAGE_UPDATED,
        actor,
        ...productTarget(current._id),
        metadata: {
          slug: current.slug,
          imageId: image._id.toString(),
          before: { alt: before },
          after: { alt },
        },
        context,
      },
      { session },
    );
    return current;
  });
  return { product: await publicProduct(product) };
}

/** `imageIds` must list every image exactly once; the first becomes the primary image. */
export async function reorderProductImages(actor, productId, { imageIds }, context = null) {
  const product = await inTransaction(async (session) => {
    const current = await findProduct(productId, session);
    const before = current.images.map((img) => img.id);
    const requested = imageIds.map((id) => id.toLowerCase());
    if (requested.length !== before.length || requested.some((id) => !before.includes(id))) {
      const message = 'List every image of the product exactly once (reload and try again)';
      throw ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, message, [
        { path: 'body.imageIds', message },
      ]);
    }
    if (requested.every((id, i) => id === before[i])) return current;
    const byId = new Map(current.images.map((img) => [img.id, img.toObject()]));
    current.images = requested.map((id) => byId.get(id));
    current.updatedBy = actor.id;
    await current.save({ session });
    await audit.record(
      {
        action: AUDIT_ACTIONS.PRODUCT_IMAGES_REORDERED,
        actor,
        ...productTarget(current._id),
        metadata: {
          slug: current.slug,
          before,
          after: requested,
          primaryImageId: requested[0],
          primaryChanged: requested[0] !== before[0],
        },
        context,
      },
      { session },
    );
    return current;
  });
  return { product: await publicProduct(product) };
}

/**
 * Removes the image from the gallery and from every variant that used it, then deletes the file
 * once it is unused. An active product keeps at least one image (publishing rule).
 */
export async function removeProductImage(actor, productId, imageId, context = null) {
  const { product, mediaId } = await inTransaction(async (session) => {
    const current = await findProduct(productId, session);
    const image = current.images.id(imageId);
    if (!image) throw imageNotFound();
    const cleared = [];
    for (const variant of current.variants) {
      if (variant.image?.equals(image._id)) {
        variant.image = null;
        cleared.push(variant.sku);
      }
    }
    const wasPrimary = current.images[0]._id.equals(image._id);
    current.images.pull(image._id);
    await assertPublishableIfActive(current, session);
    current.updatedBy = actor.id;
    await current.save({ session });
    await detachMedia(image.media, entity(current._id), { session });
    await audit.record(
      {
        action: AUDIT_ACTIONS.PRODUCT_IMAGE_REMOVED,
        actor,
        ...productTarget(current._id),
        metadata: {
          slug: current.slug,
          imageId: image._id.toString(),
          mediaId: image.media.toString(),
          url: image.url,
          wasPrimary,
          clearedVariants: cleared,
        },
        context,
      },
      { session },
    );
    return { product: current, mediaId: image.media };
  });
  await removeUnusedMedia([mediaId]);
  return { product: await publicProduct(product) };
}
