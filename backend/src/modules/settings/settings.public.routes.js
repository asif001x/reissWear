import { Router } from 'express';
import * as settings from './settings.controller.js';

/**
 * Public settings (no authentication): only the store identity the storefront shows. Admin
 * settings such as email verification are never exposed here.
 */
const router = Router();

router.get('/settings/public', settings.getPublicSettings);

export default router;
