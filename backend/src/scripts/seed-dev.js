// `npm run seed:dev -w backend -- --confirm-local-db=<database>`: LOCAL development data only
// (sample catalogue, shipping methods and, with SEED_DEV_PASSWORD, test accounts). See
// scripts/seedDevData.js for what it creates and scripts/localDatabaseGuard.js for the checks.
//
// Every check runs BEFORE a connection is opened. It refuses NODE_ENV other than development,
// mongodb+srv:// URIs, any non-localhost host and a missing/mismatched confirmation. It never
// updates or deletes existing data. Run `npm run seed -w backend` first.

if (process.env.NODE_ENV === 'test') {
  process.stderr.write('Refusing to seed: NODE_ENV=test. Nothing was changed.\n');
  process.exit(1);
}

const { env } = await import('../config/env.js');
const { createLogger } = await import('../config/logger.js');
const { UnsafeDatabaseError, assertLocalDevDatabase, confirmedDatabase } =
  await import('./localDatabaseGuard.js');

const logger = createLogger({ level: 'info', pretty: env.NODE_ENV === 'development' });

let target;
try {
  target = assertLocalDevDatabase({
    uri: env.MONGODB_URI,
    nodeEnv: env.NODE_ENV,
    confirm: confirmedDatabase(process.argv.slice(2)),
  });
} catch (err) {
  if (!(err instanceof UnsafeDatabaseError)) throw err;
  logger.error(err.message);
  process.exit(1);
}

const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { SeedError } = await import('./seedDatabase.js');
const { DEV_ACCOUNT_DOMAIN, parseDevPassword, runDevSeed } = await import('./seedDevData.js');

let exitCode = 0;
try {
  const password = parseDevPassword(process.env.SEED_DEV_PASSWORD);
  logger.info(`Seeding development data into local database "${target.database}"`);
  if (!(await connectDatabase({ retry: false, logger }))) {
    throw new SeedError('Could not connect to MongoDB (see the error above).');
  }
  const report = await runDevSeed({ password });
  logger.info({ created: report.created }, `Created ${report.created.length} item(s)`);
  if (report.existing.length) {
    logger.info(`${report.existing.length} item(s) already existed and were left unchanged`);
  }
  if (!report.accounts) {
    logger.info(
      `No test accounts: set SEED_DEV_PASSWORD (shell only) to create *@${DEV_ACCOUNT_DOMAIN} accounts`,
    );
  }
} catch (err) {
  exitCode = 1;
  if (err instanceof SeedError) logger.error(err.message);
  else
    logger.error({ err: { name: err.name, code: err.code, message: err.message } }, 'Seed failed');
} finally {
  await disconnectDatabase().catch(() => {});
}
process.exit(exitCode);
