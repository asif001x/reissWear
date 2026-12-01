// `npm run roles:report -w backend`: READ-ONLY. Lists how each system role in the database
// differs from the current defaults in @shop/shared (e.g. a `support` role seeded before
// Phase 7 still holding `order:update`). It never writes; corrections are made by an admin in
// /admin/roles (PATCH /admin/roles/:id, audited). See docs/SECURITY.md (system role drift).

if (process.env.NODE_ENV === 'test') {
  process.stderr.write('roles:report does not run with NODE_ENV=test.\n');
  process.exit(1);
}

const { createLogger } = await import('../config/logger.js');
const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { systemRoleDrift } = await import('../modules/roles/roles.service.js');

const logger = createLogger({ level: 'info', pretty: true });

let exitCode = 0;
try {
  if (!(await connectDatabase({ retry: false, logger }))) {
    throw new Error('Could not connect to MongoDB (see the error above).');
  }
  const drift = await systemRoleDrift();
  for (const role of drift) {
    if (!role.id) logger.warn(`${role.slug}: not seeded (run npm run seed)`);
    else if (!role.missing.length && !role.extra.length)
      logger.info(`${role.slug}: matches defaults`);
    else {
      logger.warn(
        { roleId: role.id, extra: role.extra, missing: role.missing },
        `${role.slug}: differs from the defaults`,
      );
    }
  }
} catch (err) {
  exitCode = 1;
  logger.error({ err: { name: err.name, message: err.message } }, 'roles:report failed');
} finally {
  await disconnectDatabase().catch(() => {});
}
process.exit(exitCode);
