import mongoose from 'mongoose';
import { isKnownPermission } from '@shop/shared/constants/permissions';

const { Schema } = mongoose;

/**
 * A named set of permission strings from the shared catalogue (docs/DATABASE_SCHEMA.md §1).
 * System roles (`isSystem`) are seeded from @shop/shared SYSTEM_ROLE_PERMISSIONS; they cannot
 * be deleted, and `super_admin` cannot be edited (roles.service enforces both).
 */
const roleSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    // Derived from the name at creation and never changed: users and code refer to it.
    slug: { type: String, required: true, lowercase: true, match: /^[a-z0-9_]{2,60}$/ },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    permissions: {
      type: [String],
      default: [],
      validate: [
        {
          validator: (list) => list.every(isKnownPermission),
          message: 'Every permission must exist in the permission catalogue',
        },
        {
          validator: (list) => new Set(list).size === list.length,
          message: 'Permissions must be unique',
        },
      ],
    },
    isSystem: { type: Boolean, default: false },
  },
  { timestamps: true },
);

roleSchema.index({ slug: 1 }, { unique: true });
// Case-insensitive: "Editor" and "editor" are the same role name.
roleSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

export const Role = mongoose.models.Role ?? mongoose.model('Role', roleSchema);
