import mongoose from 'mongoose';

const { Schema } = mongoose;

/**
 * Newsletter sign-ups from the home page (docs/DATABASE_SCHEMA.md `newsletterSubscribers`).
 * One document per email address or phone number: each has exactly one of the two (stored as
 * normalised by the shared schema: email lower-cased, phone digits and a leading `+`).
 */
const newsletterSubscriberSchema = new Schema(
  {
    email: { type: String, lowercase: true, trim: true, maxlength: 254, default: undefined },
    phone: { type: String, trim: true, maxlength: 20, default: undefined },
  },
  { timestamps: true, collection: 'newsletterSubscribers' },
);

// Unique among the documents that have the field (a phone-only document has no email).
newsletterSubscriberSchema.index(
  { email: 1 },
  { unique: true, name: 'email_unique', partialFilterExpression: { email: { $type: 'string' } } },
);
newsletterSubscriberSchema.index(
  { phone: 1 },
  { unique: true, name: 'phone_unique', partialFilterExpression: { phone: { $type: 'string' } } },
);
// Admin list: newest first.
newsletterSubscriberSchema.index({ createdAt: -1, _id: -1 });

export const NewsletterSubscriber =
  mongoose.models.NewsletterSubscriber ??
  mongoose.model('NewsletterSubscriber', newsletterSubscriberSchema);
