import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import { authorize } from '../../middleware/authorize.js';
import { createUploadRateLimiter } from '../../middleware/rateLimiters.js';
import { imageUpload } from '../../middleware/upload.js';
import { validate } from '../../middleware/validate.js';
import * as media from './media.controller.js';

/**
 * POST /admin/media: one image (category image, brand logo), referenced afterwards by id.
 * Product gallery images use POST /admin/products/:productId/images instead.
 * @param {{ uploadLimiter?: import('express').RequestHandler }} [options]
 */
export function createMediaRouter({ uploadLimiter = createUploadRateLimiter() } = {}) {
  const router = Router();
  router.post(
    '/media',
    authorize(P.MEDIA_UPLOAD),
    uploadLimiter,
    imageUpload(),
    validate({ body: z.strictObject({}) }),
    media.uploadMedia,
  );
  return router;
}
