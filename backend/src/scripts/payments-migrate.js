// `npm run payments:migrate -w backend`: brings payment methods seeded earlier in line with the
// defaults (bKash and Nagad enabled; SSLCommerz a disabled, not-yet-integrated gateway). See
// migratePaymentMethodDefaults() in modules/payments/paymentMethods.service.js.
//
// DRY RUN by default: it only prints what would change. To write, re-run with
//   --apply --confirm-db=<database name>
// It never deletes anything and never touches receiving account numbers, instructions, names,
// logos, orders or payment submissions. Every change is audited (system actor).

if (process.env.NODE_ENV === 'test') {
  process.stderr.write('payments:migrate does not run with NODE_ENV=test.\n');
  process.exit(1);
}

const { env, getDatabaseName } = await import('../config/env.js');
const { createLogger } = await import('../config/logger.js');

const logger = createLogger({ level: 'info', pretty: true });
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const confirm = args.find((a) => a.startsWith('--confirm-db='))?.slice('--confirm-db='.length);
const database = getDatabaseName(env.MONGODB_URI);

if (apply && (!database || confirm !== database)) {
  logger.error(
    `Refusing to write: confirm the target with --confirm-db=${database ?? '<database>'}` +
      (confirm ? ` (got "${confirm}")` : '') +
      '. Nothing was changed.',
  );
  process.exit(1);
}

const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { migratePaymentMethodDefaults } =
  await import('../modules/payments/paymentMethods.service.js');

let exitCode = 0;
try {
  if (!(await connectDatabase({ retry: false, logger }))) {
    throw new Error('Could not connect to MongoDB (see the error above).');
  }
  logger.info(`${apply ? 'Applying to' : 'Dry run on'} database "${database}"`);
  const report = await migratePaymentMethodDefaults({ apply });
  if (!report.changes.length && !report.missing.length && !report.inserted.length) {
    logger.info('Payment methods already match the defaults');
  }
  for (const c of report.changes) {
    logger.info(
      { before: c.before, after: c.after },
      `${apply ? 'Changed' : 'Would change'} ${c.code}`,
    );
  }
  if (report.missing.length) logger.info(`Would insert: ${report.missing.join(', ')}`);
  if (report.inserted.length) logger.info(`Inserted: ${report.inserted.join(', ')}`);
  for (const note of report.notes) logger.warn(note);
  if (!apply && (report.changes.length || report.missing.length)) {
    logger.info(`Nothing was changed. To apply: --apply --confirm-db=${database}`);
  }
} catch (err) {
  exitCode = 1;
  logger.error({ err: { name: err.name, message: err.message } }, 'payments:migrate failed');
} finally {
  await disconnectDatabase().catch(() => {});
}
process.exit(exitCode);
