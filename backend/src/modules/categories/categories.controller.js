import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import * as categories from './categories.service.js';

// HTTP only: input was validated by the route; `req.user` is the principal from `authenticate`.

export async function listCategories(req, res) {
  const { categories: items, meta } = await categories.listCategories(req.query);
  sendSuccess(res, items, { meta });
}

export async function getCategoryTree(req, res) {
  sendSuccess(res, await categories.getCategoryTree());
}

export async function getCategory(req, res) {
  sendSuccess(res, { category: await categories.getCategory(req.params.categoryId) });
}

export async function createCategory(req, res) {
  const category = await categories.createCategory(req.user, req.body, requestContext(req));
  sendSuccess(res, { category }, { status: 201, message: 'Category created' });
}

export async function updateCategory(req, res) {
  const category = await categories.updateCategory(
    req.user,
    req.params.categoryId,
    req.body,
    requestContext(req),
  );
  sendSuccess(res, { category }, { message: 'Category updated' });
}

export async function deleteCategory(req, res) {
  await categories.deleteCategory(req.user, req.params.categoryId, requestContext(req));
  res.status(204).end();
}

export async function reorderCategories(req, res) {
  const items = await categories.reorderCategories(req.user, req.body, requestContext(req));
  sendSuccess(res, { categories: items }, { message: 'Order saved' });
}
