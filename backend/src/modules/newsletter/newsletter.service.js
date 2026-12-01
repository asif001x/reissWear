import mongoose from 'mongoose';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { normalizePhone } from '@shop/shared/schemas/newsletter';
import { ApiError } from '../../lib/ApiError.js';
import { escapeRegex } from '../../lib/escapeRegex.js';
import { paginationMeta } from '../../lib/pagination.js';
import { isNewsletterEnabled } from '../settings/settings.service.js';
import { NewsletterSubscriber } from './newsletterSubscriber.model.js';

/**
 * POST /newsletter/subscribers with an email address or a phone number (validated and
 * normalised by the shared schema). Stores it once: signing up again changes nothing and gets
 * the same answer, so the response never tells whether it is already on the list.
 * 403 NEWSLETTER_DISABLED when the sign-up is turned off in /admin/settings.
 */
export async function subscribe(body) {
  // Exactly one of the two (strict union schema); nothing else reaches the database.
  const contact = body.email ? { email: body.email } : { phone: body.phone };
  if (!(await isNewsletterEnabled())) {
    throw ApiError.forbidden(
      ERROR_CODES.NEWSLETTER_DISABLED,
      'Newsletter sign-up is not available right now',
    );
  }
  await NewsletterSubscriber.updateOne(contact, { $setOnInsert: contact }, { upsert: true }).catch(
    (err) => {
      // Two sign-ups of the same address at once: the other one stored it.
      if (err?.code !== 11000) throw err;
    },
  );
}

const toSubscriber = (doc) => ({
  id: doc._id.toString(),
  email: doc.email ?? null,
  phone: doc.phone ?? null,
  createdAt: doc.createdAt,
});

/**
 * GET /admin/newsletter/subscribers: newest first; `q` matches part of the email address or
 * of the phone number (literal text, never a pattern).
 */
export async function listSubscribers({ page, limit, q }) {
  const contains = (text) => mongoose.trusted({ $regex: escapeRegex(text) });
  const digits = q ? normalizePhone(q) : '';
  const filter = q
    ? {
        $or: [
          { email: contains(q.toLowerCase()) },
          ...(digits ? [{ phone: contains(digits) }] : []),
        ],
      }
    : {};
  const [docs, total] = await Promise.all([
    NewsletterSubscriber.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    NewsletterSubscriber.countDocuments(filter),
  ]);
  return { subscribers: docs.map(toSubscriber), meta: paginationMeta({ page, limit, total }) };
}
