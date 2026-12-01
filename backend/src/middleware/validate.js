import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ApiError } from '../lib/ApiError.js';

const LOCATIONS = ['params', 'query', 'body'];

/**
 * validate({ body, query, params }) with Zod schemas. Replaces each location with
 * the parsed (coerced, stripped) value, or responds 400 VALIDATION_ERROR with every issue.
 * @param {Partial<Record<'params' | 'query' | 'body', import('zod').ZodType>>} schemas
 */
export function validate(schemas) {
  return (req, res, next) => {
    const details = [];

    for (const location of LOCATIONS) {
      const schema = schemas[location];
      if (!schema) continue;
      const result = schema.safeParse(req[location]);
      if (!result.success) {
        for (const issue of result.error.issues) {
          details.push({ path: [location, ...issue.path].join('.'), message: issue.message });
        }
      } else {
        // Express 5 exposes req.query as a getter, so it is redefined instead of assigned.
        Object.defineProperty(req, location, {
          value: result.data,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
    }

    if (details.length) {
      return next(ApiError.badRequest(ERROR_CODES.VALIDATION_ERROR, 'Invalid request', details));
    }
    return next();
  };
}
