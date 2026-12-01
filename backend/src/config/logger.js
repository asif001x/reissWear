import pino from 'pino';
import { env } from './env.js';

// Values at these paths are replaced before a log line is written (docs/SECURITY.md §10).
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  ...[
    'password',
    'currentPassword',
    'newPassword',
    'confirmPassword',
    'passwordHash',
    'token',
    'accessToken',
    'refreshToken',
  ]
    .concat(['clientSecret', 'secret', 'apiKey'])
    .flatMap((key) => [key, `*.${key}`]),
];

/**
 * @param {{ level?: string, pretty?: boolean, destination?: import('pino').DestinationStream }} [options]
 */
export function createLogger({ level = 'info', pretty = false, destination } = {}) {
  const options = {
    level,
    base: { service: 'shop-api' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
  };
  if (pretty && !destination) {
    options.transport = {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname,service' },
    };
  }
  return destination ? pino(options, destination) : pino(options);
}

export const logger = createLogger({
  level: env.LOG_LEVEL,
  pretty: env.NODE_ENV === 'development',
});
