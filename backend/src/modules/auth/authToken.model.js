import mongoose from 'mongoose';

const { Schema } = mongoose;

export const AUTH_TOKEN_TYPES = Object.freeze({
  EMAIL_VERIFICATION: 'email_verification',
  PASSWORD_RESET: 'password_reset',
  STAFF_INVITE: 'staff_invite',
});

// Expired tokens are kept a few days so the API can say "this link has expired" instead of
// "invalid"; the TTL index then deletes them.
const KEEP_EXPIRED_SECONDS = 3 * 24 * 60 * 60;

const authTokenSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: Object.values(AUTH_TOKEN_TYPES), required: true },
    tokenHash: { type: String, required: true }, // SHA-256; the raw token exists only in the email
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

authTokenSchema.index({ tokenHash: 1 }, { unique: true });
authTokenSchema.index({ user: 1, type: 1 });
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: KEEP_EXPIRED_SECONDS });

export const AuthToken = mongoose.models.AuthToken ?? mongoose.model('AuthToken', authTokenSchema);
