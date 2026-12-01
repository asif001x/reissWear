import { afterAll, beforeAll, beforeEach } from 'vitest';
import {
  flushPendingEmails,
  setEmailClientForTesting,
} from '../../src/integrations/email/index.js';

/**
 * TEST DOUBLE: a fake Resend client that captures outgoing email instead of calling the Resend
 * API. Only automated tests install it; production code always uses the real Resend client.
 * No test ever sends a real email.
 *
 * `failNext(error)` makes the next send answer like a Resend API error (`{ data: null, error }`);
 * `throwNext(err)` makes it reject like a network failure.
 */
export function useTestMailer() {
  const sent = [];
  const failures = [];
  const client = {
    emails: {
      send: async (payload, options) => {
        const failure = failures.shift();
        if (failure?.throws) throw failure.throws;
        if (failure) return { data: null, error: failure.error, headers: null };
        sent.push({ ...payload, idempotencyKey: options?.idempotencyKey ?? null });
        return { data: { id: `test-${sent.length}` }, error: null, headers: null };
      },
    },
  };
  beforeAll(() => setEmailClientForTesting(client));
  beforeEach(() => {
    sent.length = 0;
    failures.length = 0;
  });
  afterAll(() => setEmailClientForTesting(null));

  return {
    sent,
    client,
    /** Waits for background deliveries, then returns the messages sent to `to`. */
    async inbox(to) {
      await flushPendingEmails();
      return sent.filter((m) => m.to === to);
    },
    /** Waits for background deliveries, then empties the captured mail. */
    async clear() {
      await flushPendingEmails();
      sent.length = 0;
    },
    failNext: (error) => failures.push({ error }),
    throwNext: (err) => failures.push({ throws: err }),
    disable: () => setEmailClientForTesting(null),
    enable: () => setEmailClientForTesting(client),
  };
}

/** The one-time token from a link like http://localhost:5173/verify-email#token=… */
export function tokenFromEmail(message) {
  const match = /#token=([A-Za-z0-9_-]{43})/.exec(message.text);
  if (!match) throw new Error('No token link in email');
  return match[1];
}
