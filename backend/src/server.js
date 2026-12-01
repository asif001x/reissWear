import mongoose from 'mongoose';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { flushPendingEmails, isEmailConfigured } from './integrations/email/index.js';
import { createApp } from './app.js';
import { createShutdownHandler } from './lib/gracefulShutdown.js';
import { ensureDefaultSettings } from './modules/settings/settings.service.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(
    { port: env.PORT, env: env.NODE_ENV },
    `API listening on http://localhost:${env.PORT}`,
  );
});

server.on('error', (err) => {
  logger.fatal({ err }, 'HTTP server error');
  process.exit(1);
});

if (env.JWT_SECRET_IS_PLACEHOLDER) {
  logger.warn(
    'JWT_ACCESS_SECRET is the .env.example placeholder. Generate a random secret (refused in production).',
  );
}
if (!isEmailConfigured()) {
  logger.warn(
    'RESEND_API_KEY is not set: no email is sent; forgot-password, staff invitations (and registration while email verification is ON) fail with 503.',
  );
}

// Emails are sent after responses; let in-flight ones finish before closing the database.
const shutdown = createShutdownHandler({
  server,
  logger,
  cleanup: [flushPendingEmails, disconnectDatabase],
});

// Every time the API connects: create missing settings groups with their defaults (email
// verification OFF). Existing settings are never changed.
mongoose.connection.on('connected', () => {
  ensureDefaultSettings().catch((err) =>
    logger.error(
      { err: { name: err.name, message: err.message } },
      'Could not initialise settings',
    ),
  );
});

// Starts in the background and retries; /ready returns 503 until connected.
connectDatabase();

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// State after these is unknown: log at fatal level, then exit via the graceful path.
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled promise rejection');
  shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  shutdown('uncaughtException', 1);
});
