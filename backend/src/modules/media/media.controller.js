import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import * as media from './media.service.js';

export async function uploadMedia(req, res) {
  const uploaded = await media.uploadImage(req.user, req.file, requestContext(req));
  sendSuccess(res, { media: uploaded }, { status: 201, message: 'Image uploaded' });
}
