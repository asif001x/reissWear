import { describe, expect, it } from 'vitest';
import {
  accountExistsMessage,
  orderDeliveredMessage,
  orderPlacedMessage,
  passwordResetConfirmationMessage,
  resetPasswordMessage,
  staffInviteMessage,
  verifyEmailMessage,
  welcomeMessage,
} from '../src/integrations/email/templates/index.js';
import { formatMoney } from '../src/integrations/email/templates/format.js';

const url = 'http://localhost:5173/verify-email#token=abc';

describe('email templates', () => {
  it('render HTML and a plain-text alternative with the link and expiry', () => {
    const message = verifyEmailMessage({
      brand: 'Shop',
      name: 'Ada',
      url,
      expiresInMs: 86_400_000,
    });
    expect(message.subject).toBe('Confirm your email address for Shop');
    expect(message.html).toMatch(/^<!doctype html>/);
    expect(message.html).toContain('name="viewport"');
    expect(message.html).toContain(`href="${url}"`);
    expect(message.text).toContain(`Confirm email address: ${url}`);
    expect(message.text).toContain('expires in 24 hours');

    const reset = resetPasswordMessage({ brand: 'Shop', name: 'Ada', url, expiresInMs: 1_800_000 });
    expect(reset.text).toContain('expires in 30 minutes');
  });

  it('escape user-controlled values in HTML', () => {
    const message = verifyEmailMessage({
      brand: 'Shop',
      name: '<img src=x onerror=alert(1)>',
      url,
      expiresInMs: 86_400_000,
    });
    expect(message.html).not.toContain('<img src=x');
    expect(message.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('the account-exists notice carries no one-time token', () => {
    const message = accountExistsMessage({
      brand: 'Shop',
      name: 'Ada',
      signInUrl: 'http://localhost:5173/login',
      resetUrl: 'http://localhost:5173/forgot-password',
    });
    expect(message.text).not.toContain('#token=');
    expect(message.html).not.toContain('#token=');
  });

  const brand = {
    name: 'Noorie',
    logoUrl: 'https://shop.example/uploads/logo.webp',
    supportEmail: 'help@shop.example',
    supportPhone: '+880 1700-000000',
    address: 'House 1\nDhaka',
  };

  it('show the store name, logo and support contacts in every email', () => {
    for (const message of [
      verifyEmailMessage({ brand, name: 'Ada', url, expiresInMs: 86_400_000 }),
      resetPasswordMessage({ brand, name: 'Ada', url, expiresInMs: 1_800_000 }),
      passwordResetConfirmationMessage({
        brand,
        name: 'Ada',
        signInUrl: 'https://shop.example/login',
        resetUrl: 'https://shop.example/forgot-password',
      }),
      welcomeMessage({
        brand,
        name: 'Ada',
        shopUrl: 'https://shop.example/',
        accountUrl: 'https://shop.example/account',
      }),
      staffInviteMessage({ brand, name: 'Ada', roleName: 'Support', url, expiresInMs: 3_600_000 }),
    ]) {
      expect(message.html).toContain('src="https://shop.example/uploads/logo.webp"');
      expect(message.html).toContain('alt="Noorie"');
      expect(message.html).toContain('mailto:help@shop.example');
      expect(message.html).toContain('@media only screen and (max-width:600px)');
      expect(message.text).toContain('Questions? Contact us: help@shop.example · +880 1700-000000');
    }
  });

  it('drop links and logos that are not absolute http(s) URLs', () => {
    const message = welcomeMessage({
      brand: { name: 'Shop', logoUrl: 'javascript:alert(1)' },
      name: 'Ada',
      shopUrl: 'javascript:alert(1)',
      accountUrl: '/account',
    });
    expect(message.html).not.toContain('javascript:');
    expect(message.html).not.toContain('<img');
  });

  it('format taka from integer minor units', () => {
    expect(formatMoney(125000)).toBe('৳1,250');
    expect(formatMoney(125050)).toBe('৳1,250.50');
    expect(formatMoney(3800, 'USD')).toMatch(/^USD\s?38$/);
  });

  const order = {
    orderNumber: 'ORD-20261130-ABCD',
    items: [
      {
        name: 'Tee <b>',
        variantLabel: 'Size: M',
        quantity: 2,
        unitPrice: 250000,
        lineTotal: 500000,
      },
    ],
    totals: {
      currency: 'BDT',
      subtotal: 500000,
      discountTotal: 10000,
      taxTotal: 0,
      shippingTotal: 6000,
      grandTotal: 496000,
    },
    shippingMethod: { name: 'Inside Dhaka' },
    paymentMethod: 'bkash',
    paymentDetails: { kind: 'manual', displayName: 'bKash' },
    paymentStatus: 'unpaid',
  };

  it('order placed: items, totals, discount, payment and the order link', () => {
    const message = orderPlacedMessage({
      brand,
      name: 'Ada',
      order,
      url: 'https://shop.example/account/orders/ORD-20261130-ABCD',
      guest: false,
    });
    expect(message.subject).toBe('Order ORD-20261130-ABCD confirmed');
    for (const text of [
      '- Tee <b> (Size: M): 2 × ৳2,500 = ৳5,000',
      'Subtotal: ৳5,000',
      'Discount: −৳100',
      'Delivery (Inside Dhaka): ৳60',
      'Total: ৳4,960',
      'Payment method: bKash',
      'Payment status: Unpaid',
      'View order details: https://shop.example/account/orders/ORD-20261130-ABCD',
    ]) {
      expect(message.text).toContain(text);
    }
    expect(message.html).toContain('Tee &lt;b&gt;');
    expect(message.html).not.toContain('Tee <b>');
  });

  it('order delivered: confirmation, link and support information', () => {
    const message = orderDeliveredMessage({
      brand,
      name: 'Ada',
      order,
      url: 'https://shop.example/orders/track',
      guest: true,
    });
    expect(message.subject).toBe('Order ORD-20261130-ABCD delivered');
    expect(message.text).toContain('has been delivered');
    expect(message.text).toContain('help@shop.example or +880 1700-000000');
    expect(message.text).toContain('Track your order: https://shop.example/orders/track');
  });
});
