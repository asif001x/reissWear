import { renderLayout, renderText } from './layout.js';
import { formatMoney, paymentStatusText } from './format.js';

/**
 * Email templates. Each takes `brand` (layout.js Brand: store name, logo, support contacts, or
 * a plain name) plus its own data, and returns { subject, html, text }. Values are escaped by
 * the layout; nothing here builds HTML from data.
 */

const build = (subject, content) => ({
  subject,
  html: renderLayout(content),
  text: renderText(content),
});

const nameOf = (brand) => (typeof brand === 'string' ? brand : brand?.name) || 'Shop';
const hours = (ms) => Math.round(ms / 3_600_000);
const minutes = (ms) => Math.round(ms / 60_000);

/** @param {{ brand: object | string, name: string, url: string, expiresInMs: number }} data */
export const verifyEmailMessage = ({ brand, name, url, expiresInMs }) =>
  build(`Confirm your email address for ${nameOf(brand)}`, {
    brand,
    preheader: 'Confirm your email to finish creating your account.',
    heading: 'Confirm your email address',
    paragraphs: [
      `Hi ${name},`,
      `Thanks for creating a ${nameOf(brand)} account. Please confirm that this is your email address to start using it.`,
    ],
    button: { label: 'Confirm email address', url },
    note: `This link expires in ${hours(expiresInMs)} hours and can be used once. If you did not create an account, you can ignore this email.`,
  });

/** @param {{ brand: object | string, name: string, url: string, expiresInMs: number }} data */
export const resetPasswordMessage = ({ brand, name, url, expiresInMs }) =>
  build(`Reset your ${nameOf(brand)} password`, {
    brand,
    preheader: 'Use this link to choose a new password.',
    heading: 'Reset your password',
    paragraphs: [
      `Hi ${name},`,
      'We received a request to reset the password for your account. Choose a new password using the button below. You will be signed out of all devices.',
    ],
    button: { label: 'Choose a new password', url },
    note: `This link expires in ${minutes(expiresInMs)} minutes and can be used once. If you did not ask to reset your password, ignore this email: your password will not change.`,
  });

/**
 * After a password was reset with an emailed link (mandatory). No link that changes anything:
 * only where to go if it was not the account owner.
 * @param {{ brand: object | string, name: string, signInUrl: string, resetUrl: string }} data
 */
export const passwordResetConfirmationMessage = ({ brand, name, signInUrl, resetUrl }) =>
  build(`Your ${nameOf(brand)} password was changed`, {
    brand,
    preheader: 'Your password was reset and you were signed out everywhere.',
    heading: 'Your password was changed',
    paragraphs: [
      `Hi ${name},`,
      'The password for your account was just reset. For your security, every device signed in to your account has been signed out.',
      `If you did this, there is nothing else to do. If you did not, reset your password again right away (${resetUrl}) and contact us.`,
    ],
    button: { label: 'Sign in', url: signInUrl },
    note: 'We will never ask for your password by email or phone.',
  });

/**
 * First email of a new customer account (optional): sent once the account is usable.
 * @param {{ brand: object | string, name: string, shopUrl: string, accountUrl: string }} data
 */
export const welcomeMessage = ({ brand, name, shopUrl, accountUrl }) =>
  build(`Welcome to ${nameOf(brand)}`, {
    brand,
    preheader: 'Your account is ready.',
    heading: `Welcome to ${nameOf(brand)}`,
    paragraphs: [
      `Hi ${name},`,
      'Your account is ready. You can now check out faster, save delivery addresses and follow your orders from your account.',
      `Manage your account any time: ${accountUrl}`,
    ],
    button: { label: 'Start shopping', url: shopUrl },
    note: 'You are receiving this because an account was created with this email address.',
  });

/**
 * Staff invitation. The link sets the first password; nothing else about the account is in it.
 * @param {{ brand: object | string, name: string, roleName: string, url: string, expiresInMs: number }} data
 */
export const staffInviteMessage = ({ brand, name, roleName, url, expiresInMs }) =>
  build(`You have been invited to the ${nameOf(brand)} admin`, {
    brand,
    preheader: `Set a password to join the ${nameOf(brand)} team.`,
    heading: 'You have been invited',
    paragraphs: [
      `Hi ${name},`,
      `You have been invited to join the ${nameOf(brand)} admin dashboard with the ${roleName} role. Choose a password to activate your staff account.`,
    ],
    button: { label: 'Accept invitation', url },
    note: `This link expires in ${hours(expiresInMs)} hours and can be used once. If you were not expecting this invitation, you can ignore this email.`,
  });

/** Sent instead of a verification email when someone registers with an existing, verified address. */
export const accountExistsMessage = ({ brand, name, signInUrl, resetUrl }) =>
  build(`Someone tried to create a ${nameOf(brand)} account with your email`, {
    brand,
    preheader: 'You already have an account with this email address.',
    heading: 'You already have an account',
    paragraphs: [
      `Hi ${name},`,
      `Someone (hopefully you) tried to create a new ${nameOf(brand)} account with this email address. You already have an account, so no new account was created.`,
      `If you have forgotten your password, you can reset it here: ${resetUrl}`,
    ],
    button: { label: 'Sign in', url: signInUrl },
    note: 'If this was not you, no action is needed. Your account has not been changed.',
  });

/**
 * Order confirmation (optional), from the order as stored at placement (prices and names are
 * the order's snapshot). No address, phone or payment account details.
 * @param {{ brand: object | string, name: string, order: object, url: string, guest: boolean }} data
 */
export function orderPlacedMessage({ brand, name, order, url, guest }) {
  const { currency } = order.totals;
  const money = (n) => formatMoney(n, currency);
  const rows = [
    { label: 'Subtotal', value: money(order.totals.subtotal) },
    ...(order.totals.discountTotal > 0
      ? [{ label: 'Discount', value: `−${money(order.totals.discountTotal)}` }]
      : []),
    {
      label: `Delivery${order.shippingMethod?.name ? ` (${order.shippingMethod.name})` : ''}`,
      value: order.totals.shippingTotal > 0 ? money(order.totals.shippingTotal) : 'Free',
    },
    ...(order.totals.taxTotal > 0 ? [{ label: 'Tax', value: money(order.totals.taxTotal) }] : []),
    { label: 'Total', value: money(order.totals.grandTotal), strong: true },
    { label: 'Payment method', value: order.paymentDetails?.displayName ?? order.paymentMethod },
    {
      label: 'Payment status',
      value: paymentStatusText(order.paymentStatus, order.paymentDetails?.kind),
    },
  ];
  return build(`Order ${order.orderNumber} confirmed`, {
    brand,
    preheader: `We received your order ${order.orderNumber}.`,
    heading: 'Thank you for your order',
    paragraphs: [
      `Hi ${name},`,
      `We received your order ${order.orderNumber} and will let you know when it is on its way.`,
    ],
    items: order.items.map((item) => ({
      name: item.name,
      variant: item.variantLabel || '',
      quantity: item.quantity,
      unitPrice: money(item.unitPrice),
      lineTotal: money(item.lineTotal),
    })),
    rows,
    afterRows: guest
      ? [
          `To see your order, open the order tracking page and enter the order number ${order.orderNumber} with the phone number you used.`,
        ]
      : [],
    button: { label: guest ? 'Track your order' : 'View order details', url },
    note: 'Keep this email for your records. If you did not place this order, please contact us.',
  });
}

/**
 * Delivery confirmation (optional), sent once when an order becomes delivered.
 * @param {{ brand: object | string, name: string, order: object, url: string, guest: boolean }} data
 */
export function orderDeliveredMessage({ brand, name, order, url, guest }) {
  const brandValue = typeof brand === 'string' ? { name: brand } : (brand ?? {});
  const contacts = [brandValue.supportEmail, brandValue.supportPhone].filter(Boolean);
  return build(`Order ${order.orderNumber} delivered`, {
    brand,
    preheader: `Your order ${order.orderNumber} has been delivered.`,
    heading: 'Your order has been delivered',
    paragraphs: [
      `Hi ${name},`,
      `Your order ${order.orderNumber} has been delivered. We hope you enjoy it.`,
      contacts.length
        ? `If anything is missing or not right, contact us at ${contacts.join(' or ')} and mention your order number.`
        : 'If anything is missing or not right, contact us and mention your order number.',
    ],
    afterRows: guest
      ? [`To see your order, use the order number ${order.orderNumber} and your phone number.`]
      : [],
    button: { label: guest ? 'Track your order' : 'View order details', url },
    note: `Thank you for shopping with ${nameOf(brand)}.`,
  });
}
