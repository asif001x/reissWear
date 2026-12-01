import { sendSuccess } from '../../lib/response.js';
import * as newsletter from './newsletter.service.js';

// HTTP only.

/** POST /newsletter/subscribers (public). The same answer whether the email or phone is new or not. */
export async function subscribe(req, res) {
  await newsletter.subscribe(req.body);
  sendSuccess(res, null, { status: 201, message: 'You are subscribed' });
}

/** GET /admin/newsletter/subscribers (`customer:read`). */
export async function listSubscribers(req, res) {
  const { subscribers, meta } = await newsletter.listSubscribers(req.query);
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, subscribers, { meta });
}
