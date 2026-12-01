import { EMAIL_TYPES, notificationFieldOf } from '@shop/shared/constants/emailNotifications';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { sendEmailInBackground } from '../../integrations/email/index.js';
import {
  orderDeliveredMessage,
  orderPlacedMessage,
  passwordResetConfirmationMessage,
  welcomeMessage,
} from '../../integrations/email/templates/index.js';
import { getEmailBranding, isEmailNotificationEnabled } from '../settings/settings.service.js';
import { User } from '../users/user.model.js';

/**
 * Transactional emails that are not part of a token flow (ADR-023). Every function returns at
 * once: the email is built and sent after the response (sendEmailInBackground), so a slow or
 * failing Resend API never fails or delays registration, checkout or a status change.
 *
 * Optional emails (welcome, order placed, order delivered) check their switch in Settings →
 * Email notifications when they are built, so the switch applies to the very next email.
 * Mandatory security emails (password reset confirmation) never check a switch.
 */

/** The optional email is ON? Logs (type only) when it is skipped. */
async function enabled(type) {
  const on = await isEmailNotificationEnabled(notificationFieldOf(type));
  if (!on) logger.info({ email: type }, 'Email not sent: switched off in Settings');
  return on;
}

const orderUrl = (order) =>
  order.user
    ? `${env.CLIENT_URL}/account/orders/${encodeURIComponent(order.orderNumber)}`
    : // Guests: the tracking page (order number + phone). The private order key is never emailed.
      `${env.CLIENT_URL}/orders/track`;

/**
 * Welcome email for a customer account that just became usable: at registration when email
 * verification is OFF, or when the address is verified while it is ON. Sent at most once per
 * account (`welcomeEmailSentAt` is claimed atomically before sending).
 * @param {{ _id: unknown, email: string, name: string }} user
 */
export function sendWelcomeEmail(user) {
  return sendEmailInBackground(EMAIL_TYPES.WELCOME, async () => {
    if (!(await enabled(EMAIL_TYPES.WELCOME))) return null;
    const claimed = await User.updateOne(
      { _id: user._id, welcomeEmailSentAt: null },
      { $set: { welcomeEmailSentAt: new Date() } },
    );
    if (!claimed.modifiedCount) return null;
    return {
      to: user.email,
      ...welcomeMessage({
        brand: await getEmailBranding(),
        name: user.name,
        shopUrl: `${env.CLIENT_URL}/`,
        accountUrl: `${env.CLIENT_URL}/account`,
      }),
      idempotencyKey: `welcome/${user._id}`,
    };
  });
}

/**
 * Mandatory: tells the account owner their password was reset with an emailed link (so an
 * unexpected reset is noticed). Has no switch.
 * @param {{ email: string, name: string }} user
 */
export function sendPasswordResetConfirmationEmail(user) {
  return sendEmailInBackground(EMAIL_TYPES.PASSWORD_RESET_CONFIRMATION, async () => ({
    to: user.email,
    ...passwordResetConfirmationMessage({
      brand: await getEmailBranding(),
      name: user.name,
      signInUrl: `${env.CLIENT_URL}/login`,
      resetUrl: `${env.CLIENT_URL}/forgot-password`,
    }),
  }));
}

/**
 * Order confirmation, once per order: called only for a newly placed order (never for an
 * idempotent replay), and the Resend idempotency key stops a retried send. Guests who gave no
 * email get nothing.
 * @param {object} order the order as stored (lean or document)
 */
export function sendOrderPlacedEmail(order) {
  if (!order?.customer?.email) return null;
  return sendEmailInBackground(EMAIL_TYPES.ORDER_PLACED, async () => {
    if (!(await enabled(EMAIL_TYPES.ORDER_PLACED))) return null;
    return {
      to: order.customer.email,
      ...orderPlacedMessage({
        brand: await getEmailBranding(),
        name: order.customer.name,
        order,
        url: orderUrl(order),
        guest: !order.user,
      }),
      idempotencyKey: `order-placed/${order._id}`,
    };
  });
}

/**
 * Delivery confirmation: called only by the status change that moved the order into
 * `delivered` (the state machine allows that once: delivered is final, and the change is a
 * conditional update on the previous status). The idempotency key stops a retried send.
 * @param {object} order the order after the change
 */
export function sendOrderDeliveredEmail(order) {
  if (!order?.customer?.email) return null;
  return sendEmailInBackground(EMAIL_TYPES.ORDER_DELIVERED, async () => {
    if (!(await enabled(EMAIL_TYPES.ORDER_DELIVERED))) return null;
    return {
      to: order.customer.email,
      ...orderDeliveredMessage({
        brand: await getEmailBranding(),
        name: order.customer.name,
        order,
        url: orderUrl(order),
        guest: !order.user,
      }),
      idempotencyKey: `order-delivered/${order._id}`,
    };
  });
}
