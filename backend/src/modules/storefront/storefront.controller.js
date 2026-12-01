import { sendSuccess } from '../../lib/response.js';
import * as storefront from './storefront.service.js';

// Public, identical for every visitor (no cookies read), so shared caches may keep it briefly.
// Admin changes reach the shop within a minute.
const cacheable = (res) => res.set('Cache-Control', 'public, max-age=60');

export async function getCategoryTree(req, res) {
  cacheable(res);
  sendSuccess(res, await storefront.getCategoryTree());
}

export async function getCategory(req, res) {
  cacheable(res);
  sendSuccess(res, { category: await storefront.getCategory(req.params.slug) });
}

export async function listBrands(req, res) {
  const { brands, meta } = await storefront.listBrands(req.query);
  cacheable(res);
  sendSuccess(res, brands, { meta });
}

export async function getBrand(req, res) {
  cacheable(res);
  sendSuccess(res, { brand: await storefront.getBrand(req.params.slug) });
}

export async function listProducts(req, res) {
  const { products, meta } = await storefront.listProducts(req.query);
  cacheable(res);
  sendSuccess(res, products, { meta });
}

export async function getProduct(req, res) {
  cacheable(res);
  sendSuccess(res, { product: await storefront.getProduct(req.params.slug) });
}

export async function relatedProducts(req, res) {
  cacheable(res);
  sendSuccess(res, { products: await storefront.relatedProducts(req.params.slug) });
}
