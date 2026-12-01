// `npm run sales:backfill -w backend`: recalculates every product's `soldCount` (the "Best
// selling" order) from the orders: units of each line in orders that are not cancelled. See
// recalculateSoldCounts() in modules/products/productSales.service.js.
//
// DRY RUN by default: it only prints what would change. To write, re-run with
//   --apply --confirm-db=<database name>
// Safe to run more than once: it sets each count to the recalculated total (never adds to it),
// in one transaction. It changes nothing but `products.soldCount`.

if (process.env.NODE_ENV === 'test') {
  process.stderr.write('sales:backfill does not run with NODE_ENV=test.\n');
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
const { recalculateSoldCounts } = await import('../modules/products/productSales.service.js');

let exitCode = 0;
try {
  if (!(await connectDatabase({ retry: false, logger }))) {
    throw new Error('Could not connect to MongoDB (see the error above).');
  }
  logger.info(`${apply ? 'Applying to' : 'Dry run on'} database "${database}"`);
  const report = await recalculateSoldCounts({ apply });
  if (!report.changes.length) {
    logger.info(`All ${report.products} products already have the right sold count`);
  }
  for (const c of report.changes) {
    logger.info(`${apply ? 'Set' : 'Would set'} "${c.name}": ${c.before ?? 'none'} → ${c.after}`);
  }
  if (!apply && report.changes.length) {
    logger.info(`Nothing was changed. To apply: --apply --confirm-db=${database}`);
  }
} catch (err) {
  exitCode = 1;
  logger.error({ err: { name: err.name, message: err.message } }, 'sales:backfill failed');
} finally {
  await disconnectDatabase().catch(() => {});
}
process.exit(exitCode);
