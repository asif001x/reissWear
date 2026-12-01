import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import * as shipping from './shipping.service.js';

export async function listMethods(req, res) {
  sendSuccess(res, { methods: await shipping.listMethods() });
}

export async function createMethod(req, res) {
  const method = await shipping.createMethod(req.user, req.body, requestContext(req));
  sendSuccess(res, { method }, { status: 201, message: 'Shipping method created' });
}

export async function updateMethod(req, res) {
  const method = await shipping.updateMethod(
    req.user,
    req.params.methodId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, { method }, { message: 'Shipping method saved' });
}
