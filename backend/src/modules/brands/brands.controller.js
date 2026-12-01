import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import * as brands from './brands.service.js';

export async function listBrands(req, res) {
  const { brands: items, meta } = await brands.listBrands(req.query);
  sendSuccess(res, items, { meta });
}

export async function getBrand(req, res) {
  sendSuccess(res, { brand: await brands.getBrand(req.params.brandId) });
}

export async function createBrand(req, res) {
  const brand = await brands.createBrand(req.user, req.body, requestContext(req));
  sendSuccess(res, { brand }, { status: 201, message: 'Brand created' });
}

export async function updateBrand(req, res) {
  const brand = await brands.updateBrand(
    req.user,
    req.params.brandId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, { brand }, { message: 'Brand updated' });
}

export async function deleteBrand(req, res) {
  await brands.deleteBrand(req.user, req.params.brandId, requestContext(req));
  res.status(204).end();
}
