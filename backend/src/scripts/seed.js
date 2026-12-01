// `npm run seed -w backend`: system roles + first super admin (Phase 2). Never run by the
// server; run it by hand against the database in backend/.env (MONGODB_URI).

// Checked before anything loads configuration or opens a connection: a test environment must
// never be seeded, and tests use their own in-memory database (runSeed is tested directly).
if (process.env.NODE_ENV === 'test') {
  process.stderr.write('Refusing to seed: NODE_ENV=test. Nothing was changed.\n');
  process.exit(1);
}

const { env } = await import('../config/env.js');
const { createLogger } = await import('../config/logger.js');
const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { SeedError, parseSuperAdminConfig, runSeed } = await import('./seedDatabase.js');

// Only summaries are logged: never the password, the URI or other configuration values.
const logger = createLogger({ level: 'info', pretty: env.NODE_ENV === 'development' });

let exitCode = 0;
try {
  const superAdmin = parseSuperAdminConfig(env);
  if (!(await connectDatabase({ retry: false, logger }))) {
    throw new SeedError('Could not connect to MongoDB (see the error above).');
  }
  const { roles, paymentMethods, superAdmin: admin } = await runSeed({ superAdmin });
  logger.info({ created: roles.created, existing: roles.existing }, 'System roles seeded');
  logger.info(
    { created: paymentMethods },
    'Payment methods seeded (manual methods stay inactive until an admin adds account details)',
  );
  logger.info(
    admin.status === 'created'
      ? `Super admin created (${admin.email})`
      : 'An active super admin already exists; none created',
  );
} catch (err) {
  exitCode = 1;
  if (err instanceof SeedError) logger.error(err.message);
  else logger.error({ err: { name: err.name, code: err.code } }, 'Seed failed');
} finally {
  await disconnectDatabase().catch(() => {});
}
process.exit(exitCode);
