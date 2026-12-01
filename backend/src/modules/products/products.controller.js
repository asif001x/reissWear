import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import * as images from './productImages.service.js';
import * as products from './products.service.js';
import * as variants from './variants.service.js';

export async function listProducts(req, res) {
  const { products: items, meta } = await products.listProducts(req.query);
  sendSuccess(res, items, { meta });
}

export async function getProduct(req, res) {
  sendSuccess(res, { product: await products.getProduct(req.params.productId) });
}

export async function createProduct(req, res) {
  const product = await products.createProduct(req.user, req.body, requestContext(req));
  sendSuccess(res, { product }, { status: 201, message: 'Product created' });
}

export async function updateProduct(req, res) {
  const product = await products.updateProduct(
    req.user,
    req.params.productId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, { product }, { message: 'Product updated' });
}

export async function deleteProduct(req, res) {
  await products.deleteProduct(req.user, req.params.productId, requestContext(req));
  res.status(204).end();
}

export async function addVariant(req, res) {
  const result = await variants.addVariant(
    req.user,
    req.params.productId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, result, { status: 201, message: 'Variant added' });
}

export async function updateVariant(req, res) {
  const result = await variants.updateVariant(
    req.user,
    req.params.productId,
    req.params.variantId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, result, { message: 'Variant updated' });
}

export async function removeVariant(req, res) {
  const result = await variants.removeVariant(
    req.user,
    req.params.productId,
    req.params.variantId,
    requestContext(req),
  );
  sendSuccess(res, result, { message: 'Variant removed' });
}

export async function addImage(req, res) {
  const result = await images.addProductImage(
    req.user,
    req.params.productId,
    req.file,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, result, { status: 201, message: 'Image added' });
}

export async function updateImage(req, res) {
  const result = await images.updateProductImage(
    req.user,
    req.params.productId,
    req.params.imageId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, result, { message: 'Image updated' });
}

export async function reorderImages(req, res) {
  const result = await images.reorderProductImages(
    req.user,
    req.params.productId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, result, { message: 'Images reordered' });
}

export async function removeImage(req, res) {
  const result = await images.removeProductImage(
    req.user,
    req.params.productId,
    req.params.imageId,
    requestContext(req),
  );
  sendSuccess(res, result, { message: 'Image removed' });
}
