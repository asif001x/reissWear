import { z } from 'zod';
import { COURIER_LIMITS } from '../constants/courier.js';
import { objectId } from './common.js';

/** POST /admin/orders/courier/bulk: the orders to send to Steadfast (one list page at most). */
export const courierBulkBody = z.strictObject({
  orderIds: z
    .array(objectId)
    .min(1, 'Select at least one order')
    .max(COURIER_LIMITS.ADMIN_BULK_MAX, `At most ${COURIER_LIMITS.ADMIN_BULK_MAX} orders at once`)
    .refine((ids) => new Set(ids).size === ids.length, 'Each order once'),
});

/**
 * Steadfast webhook body. Only `consignment_id` is used (it names the parcel; the status is
 * then read from Steadfast's status API). Other fields Steadfast sends are accepted and
 * ignored, so a change in their payload does not break the webhook.
 */
export const steadfastWebhookBody = z.looseObject({
  consignment_id: z.union([
    z.number().int().positive(),
    z.string().regex(/^\d{1,20}$/, 'Invalid consignment id'),
  ]),
});
