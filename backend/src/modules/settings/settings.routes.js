import { Router } from 'express';
import { PERMISSIONS as P } from '@shop/shared/constants/permissions';
import {
  adminSettingsUpdateBody,
  emailNotificationsUpdateBody,
} from '@shop/shared/schemas/settings';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import * as settings from './settings.controller.js';

/** Mounted on the admin router (authenticate + requireStaff already ran). */
const router = Router();

router.get('/settings', authorize(P.SETTINGS_READ), settings.getSettings);
router.patch(
  '/settings',
  authorize(P.SETTINGS_UPDATE),
  validate({ body: adminSettingsUpdateBody }),
  settings.updateSettings,
);
// Optional emails ON/OFF. `email_notifications:manage` is reserved for the Super Admin
// (RESERVED_PERMISSIONS): no other role, system or custom, can hold it.
router.patch(
  '/settings/email-notifications',
  authorize(P.EMAIL_NOTIFICATIONS_MANAGE),
  validate({ body: emailNotificationsUpdateBody }),
  settings.updateEmailNotifications,
);

export default router;
