import multer from 'multer';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { env } from '../config/env.js';
import { ApiError } from '../lib/ApiError.js';

/**
 * One image per request, as `multipart/form-data` field `file` (docs/SECURITY.md §8).
 * Memory storage: nothing touches the disk until the content has been checked and re-encoded
 * (media/imageProcessing.js). The client's file name and MIME type are never trusted.
 * Text fields (e.g. `alt`) land in `req.body` and are validated by the route's schema.
 * `optional: true` (payment screenshots): the image may be left out, and a JSON request without
 * any file is accepted too; whether the file is required is then decided by the service.
 * @param {{ maxBytes?: number, field?: string, optional?: boolean }} [options]
 */
export function imageUpload({
  maxBytes = env.UPLOAD_MAX_FILE_SIZE_MB * 1024 * 1024,
  field = 'file',
  optional = false,
} = {}) {
  const parse = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 5, fieldSize: 1024, parts: 6 },
  }).single(field);
  const megabytes = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;

  return (req, res, next) => {
    if (!req.is('multipart/form-data')) {
      if (optional && req.is('application/json')) return next();
      return next(
        new ApiError(
          415,
          ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
          'Send the image as multipart/form-data',
        ),
      );
    }
    return parse(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(
            new ApiError(
              413,
              ERROR_CODES.PAYLOAD_TOO_LARGE,
              `Images can be at most ${megabytes} MB`,
            ),
          );
        }
        const message =
          err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT'
            ? `Send exactly one image in the "${field}" field`
            : 'The upload is not valid';
        return next(
          ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, message, [
            { path: err.field ?? field, message },
          ]),
        );
      }
      if (err)
        return next(ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, 'The upload is not valid'));
      if (!req.file && !optional) {
        return next(
          ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, 'Choose an image to upload', [
            { path: field, message: 'Choose an image to upload' },
          ]),
        );
      }
      // multer builds `req.body` without a prototype; give the validator a plain object.
      req.body = { ...req.body };
      return next();
    });
  };
}
