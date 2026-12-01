import { Router } from 'express';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import {
  imageUploadFields,
  productCreateBody,
  productIdParams,
  productImageOrderBody,
  productImageParams,
  productImageUpdateBody,
  productListQuery,
  productUpdateBody,
  variantCreateBody,
  variantParams,
  variantUpdateBody,
} from '@shop/shared/schemas/catalogue';
import { authorize } from '../../middleware/authorize.js';
import { createUploadRateLimiter } from '../../middleware/rateLimiters.js';
import { imageUpload } from '../../middleware/upload.js';
import { validate } from '../../middleware/validate.js';
import * as products from './products.controller.js';

/**
 * Products, their variants and their images. Mounted on the admin router (authenticate +
 * requireStaff already ran). Variants and images are part of the product, so changing them
 * needs `product:update`; uploading also needs `media:upload` (and opening stock
 * `inventory:update`, checked in the service).
 * @param {{ uploadLimiter?: import('express').RequestHandler }} [options] one per app
 */
export function createProductsRouter({ uploadLimiter = createUploadRateLimiter() } = {}) {
  const router = Router();

  router.get(
    '/products',
    authorize(P.PRODUCT_READ),
    validate({ query: productListQuery }),
    products.listProducts,
  );
  router.post(
    '/products',
    authorize(P.PRODUCT_CREATE),
    validate({ body: productCreateBody }),
    products.createProduct,
  );
  router.get(
    '/products/:productId',
    authorize(P.PRODUCT_READ),
    validate({ params: productIdParams }),
    products.getProduct,
  );
  router.patch(
    '/products/:productId',
    authorize(P.PRODUCT_UPDATE),
    validate({ params: productIdParams, body: productUpdateBody }),
    products.updateProduct,
  );
  router.delete(
    '/products/:productId',
    authorize(P.PRODUCT_DELETE),
    validate({ params: productIdParams }),
    products.deleteProduct,
  );

  router.post(
    '/products/:productId/variants',
    authorize(P.PRODUCT_UPDATE),
    validate({ params: productIdParams, body: variantCreateBody }),
    products.addVariant,
  );
  router.patch(
    '/products/:productId/variants/:variantId',
    authorize(P.PRODUCT_UPDATE),
    validate({ params: variantParams, body: variantUpdateBody }),
    products.updateVariant,
  );
  router.delete(
    '/products/:productId/variants/:variantId',
    authorize(P.PRODUCT_UPDATE),
    validate({ params: variantParams }),
    products.removeVariant,
  );

  router.post(
    '/products/:productId/images',
    authorize(P.PRODUCT_UPDATE, P.MEDIA_UPLOAD),
    validate({ params: productIdParams }),
    uploadLimiter,
    imageUpload(),
    validate({ body: imageUploadFields }),
    products.addImage,
  );
  // Fixed path before `/:imageId`.
  router.patch(
    '/products/:productId/images/order',
    authorize(P.PRODUCT_UPDATE),
    validate({ params: productIdParams, body: productImageOrderBody }),
    products.reorderImages,
  );
  router.patch(
    '/products/:productId/images/:imageId',
    authorize(P.PRODUCT_UPDATE),
    validate({ params: productImageParams, body: productImageUpdateBody }),
    products.updateImage,
  );
  router.delete(
    '/products/:productId/images/:imageId',
    authorize(P.PRODUCT_UPDATE),
    validate({ params: productImageParams }),
    products.removeImage,
  );

  return router;
}
