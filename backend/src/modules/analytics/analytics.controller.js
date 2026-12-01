import { sendSuccess } from '../../lib/response.js';
import * as analytics from './analytics.service.js';

// HTTP only. Read-only figures; never cached (they change with every order).

export async function salesAnalytics(req, res) {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { sales: await analytics.salesAnalytics(req.query) });
}

export async function topProducts(req, res) {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { topProducts: await analytics.topProducts(req.query) });
}
