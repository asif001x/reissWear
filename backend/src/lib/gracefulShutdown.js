/**
 * Builds an idempotent shutdown routine: stop accepting connections, let in-flight
 * requests finish, run cleanup (e.g. close MongoDB), then exit. A timer forces exit
 * if something hangs.
 * @param {{
 *   server: import('node:http').Server,
 *   logger: import('pino').Logger,
 *   cleanup?: Array<() => Promise<void> | void>,
 *   timeoutMs?: number,
 *   exit?: (code: number) => void,
 * }} options
 */
export function createShutdownHandler({
  server,
  logger,
  cleanup = [],
  timeoutMs = 10_000,
  exit = (code) => process.exit(code),
}) {
  let shuttingDown = false;

  return async function shutdown(reason, exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ reason }, 'Shutting down');

    const forceTimer = setTimeout(() => {
      logger.error({ timeoutMs }, 'Shutdown timed out; forcing exit');
      exit(1);
    }, timeoutMs);
    forceTimer.unref?.();

    try {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeIdleConnections?.();
      });
      for (const fn of cleanup) await fn();
      clearTimeout(forceTimer);
      logger.info('Shutdown complete');
      exit(exitCode);
    } catch (err) {
      clearTimeout(forceTimer);
      logger.error({ err }, 'Error during shutdown');
      exit(1);
    }
  };
}
