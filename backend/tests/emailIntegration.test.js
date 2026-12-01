import { beforeEach, describe, expect, it, vi } from 'vitest';

// The Resend integration against a mocked Resend SDK: what is sent, how API errors and network
// failures are handled, and what reaches the logs. No request leaves the process.

const send = vi.fn();
const constructed = [];
vi.mock('resend', () => ({
  Resend: vi.fn(function Resend(key) {
    constructed.push(key);
    this.emails = { send };
  }),
}));

const KEY = 're_unit_test_key_0123456789';
const env = {
  EMAIL_PROVIDER: 'resend',
  RESEND_API_KEY: KEY,
  EMAIL_FROM: 'Noorie Shop <no-reply@shop.example>',
  EMAIL_REPLY_TO: 'support@shop.example',
};
vi.mock('../src/config/env.js', () => ({ env }));

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
vi.mock('../src/config/logger.js', () => ({ logger }));

const email = await import('../src/integrations/email/index.js');

const message = {
  to: 'customer@example.com',
  subject: 'Reset your password',
  html: '<p>secret link http://x/reset#token=abc</p>',
  text: 'secret link http://x/reset#token=abc',
};
const logged = () =>
  JSON.stringify([logger.info.mock.calls, logger.warn.mock.calls, logger.error.mock.calls]);

beforeEach(() => {
  send.mockReset();
  logger.info.mockReset();
  logger.warn.mockReset();
  logger.error.mockReset();
  env.RESEND_API_KEY = KEY;
});

describe('Resend email integration', () => {
  it('sends through the Resend API with the configured sender and reply-to', async () => {
    send.mockResolvedValue({ data: { id: 'msg_1' }, error: null, headers: null });
    await expect(
      email.sendEmail({ ...message, idempotencyKey: 'order-placed/1' }),
    ).resolves.toEqual({ id: 'msg_1' });
    expect(constructed).toEqual([KEY]);
    expect(send).toHaveBeenCalledWith(
      {
        from: env.EMAIL_FROM,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
        replyTo: env.EMAIL_REPLY_TO,
      },
      { idempotencyKey: 'order-placed/1' },
    );
    expect(email.senderName()).toBe('Noorie Shop');
  });

  it('turns a Resend error response into EmailDeliveryError (addresses redacted)', async () => {
    send.mockResolvedValue({
      data: null,
      error: {
        name: 'validation_error',
        statusCode: 403,
        message: 'You can only send testing emails to your own email address (owner@example.com).',
      },
      headers: null,
    });
    const err = await email.sendEmail(message).catch((e) => e);
    expect(err).toBeInstanceOf(email.EmailDeliveryError);
    expect(err).toMatchObject({ code: 'validation_error', statusCode: 403 });
    expect(err.message).not.toContain('owner@example.com');
    expect(err.message).toContain('[address]');
  });

  it('turns a network failure into EmailDeliveryError', async () => {
    send.mockRejectedValue(new TypeError('fetch failed'));
    await expect(email.sendEmail(message)).rejects.toMatchObject({
      name: 'EmailDeliveryError',
      code: 'network_error',
    });
  });

  it('background sends never reject and never log the key, the recipient or the body', async () => {
    send.mockResolvedValueOnce({ data: { id: 'msg_2' }, error: null, headers: null });
    await email.sendEmailInBackground('password_reset', message);
    expect(logger.info).toHaveBeenCalledWith(
      { email: 'password_reset', messageId: 'msg_2' },
      'Email sent',
    );

    send.mockResolvedValueOnce({
      data: null,
      error: { name: 'rate_limit_exceeded', statusCode: 429, message: 'Too many requests' },
      headers: null,
    });
    await expect(email.sendEmailInBackground('password_reset', message)).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      {
        email: 'password_reset',
        err: {
          name: 'EmailDeliveryError',
          code: 'rate_limit_exceeded',
          statusCode: 429,
          message: 'Too many requests',
        },
      },
      'Email delivery failed',
    );

    send.mockRejectedValueOnce(new Error('socket hang up'));
    await expect(email.sendEmailInBackground('password_reset', message)).resolves.toBeUndefined();

    const logs = logged();
    for (const secret of [KEY, message.to, 'token=abc', 'secret link']) {
      expect(logs).not.toContain(secret);
    }
  });

  it('a builder may skip the email (returns null) and runs only when email is configured', async () => {
    const build = vi.fn(async () => null);
    await email.sendEmailInBackground('order_placed', build);
    expect(build).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();

    env.RESEND_API_KEY = undefined;
    const notCalled = vi.fn(async () => message);
    await email.sendEmailInBackground('order_placed', notCalled);
    expect(notCalled).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      { email: 'order_placed' },
      'Email not sent: RESEND_API_KEY is not set',
    );
  });

  it('without RESEND_API_KEY, work that promises an email fails with 503', () => {
    env.RESEND_API_KEY = undefined;
    expect(email.isEmailConfigured()).toBe(false);
    expect(() => email.assertEmailConfigured()).toThrow(
      expect.objectContaining({ status: 503, code: 'EMAIL_NOT_CONFIGURED' }),
    );
  });

  it('flushPendingEmails waits for in-flight deliveries', async () => {
    let release;
    send.mockReturnValueOnce(
      new Promise((resolve) => {
        release = () => resolve({ data: { id: 'late' }, error: null, headers: null });
      }),
    );
    email.sendEmailInBackground('welcome', message);
    const flushed = email.flushPendingEmails();
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    release();
    await flushed;
    expect(logger.info).toHaveBeenCalledWith({ email: 'welcome', messageId: 'late' }, 'Email sent');
  });
});
