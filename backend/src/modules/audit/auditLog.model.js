import mongoose from 'mongoose';
import {
  AUDIT_ACTOR_TYPES,
  AUDIT_OUTCOMES,
  AUDIT_TARGET_TYPES,
  isKnownAuditAction,
} from '@shop/shared/constants/audit';

const { Schema } = mongoose;

/** Entries older than this are removed by MongoDB (TTL index on `createdAt`). */
export const AUDIT_RETENTION_DAYS = 365;

/** Upper bound for the stored metadata, as JSON (audit.service trims well below this). */
export const AUDIT_METADATA_MAX_BYTES = 8 * 1024;

/**
 * One audited event (docs/DATABASE_SCHEMA.md `auditLogs`). Append-only: written only through
 * `audit.service.record()`, never updated, and never deleted by the application (only the
 * retention TTL removes entries). The hooks below refuse every update and delete issued through
 * this model, so a bug elsewhere cannot rewrite history.
 */
const auditLogSchema = new Schema(
  {
    // The signed-in account that acted; null for system and anonymous events.
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorType: { type: String, enum: Object.values(AUDIT_ACTOR_TYPES), required: true },
    // Snapshots at the time of the event: the account may be renamed, re-roled or removed later.
    actorEmail: { type: String, lowercase: true, maxlength: 254, default: null },
    actorRole: { type: String, maxlength: 60, default: null },
    action: {
      type: String,
      required: true,
      validate: { validator: isKnownAuditAction, message: 'Unknown audit action' },
    },
    outcome: {
      type: String,
      enum: Object.values(AUDIT_OUTCOMES),
      default: AUDIT_OUTCOMES.SUCCESS,
    },
    targetType: { type: String, enum: Object.values(AUDIT_TARGET_TYPES), default: null },
    targetId: { type: Schema.Types.ObjectId, default: null },
    // Event-specific details, already sanitised (no credentials, bounded size).
    metadata: {
      type: Schema.Types.Mixed,
      default: () => ({}),
      validate: {
        validator: (value) =>
          value !== null &&
          typeof value === 'object' &&
          !Array.isArray(value) &&
          Buffer.byteLength(JSON.stringify(value)) <= AUDIT_METADATA_MAX_BYTES,
        message: 'Audit metadata must be a small object',
      },
    },
    ipAddress: { type: String, maxlength: 64, default: null },
    userAgent: { type: String, maxlength: 300, default: null },
    requestId: { type: String, maxlength: 64, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    minimize: false,
    versionKey: false,
  },
);

// Listing: newest first with a stable tie-break (cursor = createdAt + _id).
auditLogSchema.index({ createdAt: -1, _id: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1, _id: -1 });
auditLogSchema.index({ actorEmail: 1, createdAt: -1, _id: -1 });
auditLogSchema.index({ action: 1, createdAt: -1, _id: -1 });
auditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1, _id: -1 });
// Retention.
auditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: AUDIT_RETENTION_DAYS * 24 * 3600 });

const appendOnly = () => {
  throw new Error('Audit log entries are append-only');
};
for (const op of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
]) {
  auditLogSchema.pre(op, appendOnly);
}
auditLogSchema.pre('save', function rejectEdits() {
  if (!this.isNew) appendOnly();
});
auditLogSchema.pre('deleteOne', { document: true, query: false }, appendOnly);
auditLogSchema.pre('bulkWrite', appendOnly);

export const AuditLog = mongoose.models.AuditLog ?? mongoose.model('AuditLog', auditLogSchema);
