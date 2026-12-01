import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDatabase } from '../src/config/database.js';
import { logger } from '../src/config/logger.js';
import { flushPendingEmails } from '../src/integrations/email/index.js';
import { ensureDefaultSettings } from '../src/modules/settings/settings.service.js';

// Vercel serverless entry (backend/vercel.json routes every path here). The same Express app
// as src/server.js, without listen() or process signals: Vercel calls this handler per request
// and keeps the instance (and its MongoDB connection) warm between requests.

const app = createApp();
let connecting = null;

/** Connects once per instance; a failed attempt is retried by the next request. */
function ensureDatabase() {
  if (mongoose.connection.readyState === 1) return Promise.resolve(true);
  connecting ??= connectDatabase({ retry: false })
    .then(async (ok) => {
      if (ok) {
        await ensureDefaultSettings().catch((err) =>
          logger.error(
            { err: { name: err.name, message: err.message } },
            'Could not initialise settings',
          ),
        );
      }
      return ok;
    })
    .finally(() => {
      connecting = null;
    });
  return connecting;
}

export default async function handler(req, res) {
  // Not connected → the app still answers (/ready says 503; data routes fail with an error).
  await ensureDatabase();
  const done = new Promise((resolve) => {
    res.once('finish', resolve);
    res.once('close', resolve);
  });
  app(req, res);
  await done;
  // Emails are sent after the response; let them finish before the invocation ends.
  await flushPendingEmails();
}
