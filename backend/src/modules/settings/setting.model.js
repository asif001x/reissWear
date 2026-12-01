import mongoose from 'mongoose';
import { SETTING_KEYS } from '@shop/shared/constants/settings';

const { Schema } = mongoose;

/**
 * Global store settings (docs/DATABASE_SCHEMA.md `settings`): one document per group, keyed
 * by `key`. `value` is validated by the group's schema in @shop/shared/schemas/settings before
 * it is written; the service never writes fields it does not know (no mass assignment).
 */
const settingSchema = new Schema(
  {
    key: { type: String, required: true, enum: Object.values(SETTING_KEYS) },
    value: { type: Schema.Types.Mixed, required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, minimize: false },
);

settingSchema.index({ key: 1 }, { unique: true });

export const Setting = mongoose.models.Setting ?? mongoose.model('Setting', settingSchema);
