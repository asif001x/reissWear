import { requestContext } from '../../lib/requestContext.js';
import { sendSuccess } from '../../lib/response.js';
import * as settings from './settings.service.js';

export async function getSettings(req, res) {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { settings: await settings.getAdminSettings() });
}

export async function updateSettings(req, res) {
  const updated = await settings.updateSettings(req.user, req.body, requestContext(req));
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { settings: updated }, { message: 'Settings saved' });
}

/** PATCH /admin/settings/email-notifications (Super Admin only). */
export async function updateEmailNotifications(req, res) {
  const updated = await settings.updateEmailNotifications(req.user, req.body, requestContext(req));
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { settings: updated }, { message: 'Email notifications saved' });
}

/** GET /settings/public: store identity and home banner (public, revalidated on every request). */
export async function getPublicSettings(req, res) {
  res.set('Cache-Control', 'no-cache');
  sendSuccess(res, await settings.getPublicSettings());
}
