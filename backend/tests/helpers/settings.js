import { SETTING_KEYS } from '@shop/shared/constants/settings';
import { Setting } from '../../src/modules/settings/setting.model.js';

/**
 * Persists `requireEmailVerification` directly (as an admin save would). Test helper only:
 * the default on a fresh database is OFF.
 */
export const setEmailVerificationRequired = (required) =>
  Setting.updateOne(
    { key: SETTING_KEYS.CUSTOMER_ACCOUNTS },
    { $set: { value: { requireEmailVerification: required } } },
    { upsert: true },
  );
