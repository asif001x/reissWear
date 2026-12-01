import mongoose from 'mongoose';

const { Schema } = mongoose;

/**
 * One refresh token = one session document. Rotation creates a new document in the same
 * `familyId` and marks the old one `replacedBy`. Presenting a replaced or revoked token is
 * treated as theft and revokes the whole family (docs/SECURITY.md §2).
 */
const sessionSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true }, // SHA-256 of the opaque refresh token
    familyId: { type: String, required: true },
    persistent: { type: Boolean, default: false }, // "remember me"
    replacedBy: { type: Schema.Types.ObjectId, default: null },
    rotatedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    userAgent: { type: String, maxlength: 300, default: null },
    ip: { type: String, maxlength: 64, default: null },
    lastUsedAt: { type: Date, default: () => new Date() },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

sessionSchema.index({ tokenHash: 1 }, { unique: true });
sessionSchema.index({ user: 1, revokedAt: 1 });
sessionSchema.index({ familyId: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Session = mongoose.models.Session ?? mongoose.model('Session', sessionSchema);
