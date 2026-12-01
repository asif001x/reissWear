import mongoose from 'mongoose';
import { MAX_ADDRESSES } from '@shop/shared/schemas/account';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';

const { Schema } = mongoose;

export const USER_STATUS = Object.freeze({
  // Staff only: invited and not yet accepted. Cannot sign in or authenticate (Phase 2).
  INVITED: 'invited',
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
  DELETED: 'deleted',
});

const addressSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true, maxlength: 25 },
    line1: { type: String, required: true, trim: true, maxlength: 200 },
    line2: { type: String, trim: true, maxlength: 200, default: null },
    area: { type: String, trim: true, maxlength: 100, default: null },
    city: { type: String, required: true, trim: true, maxlength: 100 },
    state: { type: String, required: true, trim: true, maxlength: 100 },
    // Optional: not every country uses postal codes.
    postalCode: { type: String, trim: true, maxlength: 12, default: null },
    country: { type: String, required: true, uppercase: true, match: /^[A-Z]{2}$/ },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    // Normalised (trimmed, lowercased) by the shared Zod schema and here; unique index below.
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    phone: { type: String, trim: true, maxlength: 25, default: null },
    accountType: {
      type: String,
      enum: Object.values(ACCOUNT_TYPES),
      default: ACCOUNT_TYPES.CUSTOMER,
    },
    // Staff only: their permissions come from this role, re-read on every request (Phase 2, D1).
    role: {
      type: Schema.Types.ObjectId,
      ref: 'Role',
      default: null,
      required: [
        function roleRequiredForStaff() {
          return this.accountType === ACCOUNT_TYPES.STAFF;
        },
        'Staff accounts need a role',
      ],
    },
    status: { type: String, enum: Object.values(USER_STATUS), default: USER_STATUS.ACTIVE },
    emailVerifiedAt: { type: Date, default: null },
    // When the (optional) welcome email was claimed for sending: at most one per account.
    welcomeEmailSentAt: { type: Date, default: null },
    passwordChangedAt: { type: Date, default: null },
    failedLoginAttempts: { type: Number, default: 0, min: 0 },
    lockUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    acceptedTermsAt: { type: Date, default: null },
    marketingOptIn: { type: Boolean, default: false },
    addresses: {
      type: [addressSchema],
      default: [],
      validate: [
        {
          validator: (list) => list.length <= MAX_ADDRESSES,
          message: `At most ${MAX_ADDRESSES} addresses`,
        },
        {
          validator: (list) => list.filter((a) => a.isDefault).length <= 1,
          message: 'Only one default address is allowed',
        },
      ],
    },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    // Address changes are read-modify-write: a concurrent edit fails instead of being lost.
    optimisticConcurrency: true,
  },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ accountType: 1, status: 1, createdAt: -1 });
userSchema.index({ role: 1 });

export const User = mongoose.models.User ?? mongoose.model('User', userSchema);
