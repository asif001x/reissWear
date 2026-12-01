// `npm run currency:audit -w backend`: READ-ONLY. Reports stored money by currency before
// staff review prices after the store currency changed to BDT (see scripts/currencyAudit.js).
// It never writes, converts or reinterprets anything; it prints counts and amounts only (no
// customer data).

if (process.env.NODE_ENV === 'test') {
  process.stderr.write('currency:audit does not run with NODE_ENV=test.\n');
  process.exit(1);
}

const { createLogger } = await import('../config/logger.js');
const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { currencyAudit } = await import('./currencyAudit.js');

const logger = createLogger({ level: 'info', pretty: true });
const minor = (n) => (n === null || n === undefined ? '—' : (n / 100).toFixed(2));

let exitCode = 0;
try {
  if (!(await connectDatabase({ retry: false, logger }))) {
    throw new Error('Could not connect to MongoDB (see the error above).');
  }
  const report = await currencyAudit();
  logger.info(`Store currency: ${report.storeCurrency}`);
  if (!report.orders.length) logger.info('Orders: none');
  for (const o of report.orders) {
    const line = `Orders in ${o.currency}: ${o.orders} (${o.open} open), total ${o.currency} ${minor(o.grandTotal)}`;
    if (o.historical) {
      logger.warn(
        `${line}: kept in ${o.currency} as placed (never converted). Open ones cannot take bKash/Nagad submissions; settle them with the customer.`,
      );
    } else logger.info(line);
  }
  for (const s of report.submissions) {
    const line = `Payment submissions in ${s.currency}, ${s.status}: ${s.count}`;
    if (s.currency !== report.storeCurrency) logger.warn(`${line} (historical, not converted)`);
    else logger.info(line);
  }
  const u = report.unlabelled;
  logger.warn(
    `Stored WITHOUT a currency and now read as ${report.storeCurrency}: ${u.products} product(s), ` +
      `${u.variants} variant(s), prices ${minor(u.minVariantPrice)} to ${minor(u.maxVariantPrice)}; ` +
      `${u.carts} cart(s) with ${u.cartLines} line(s).`,
  );
  for (const m of u.shippingMethods) {
    logger.warn(
      `Shipping method ${m.code} (${m.status}): fee ${minor(m.fee)}, free from ${minor(m.freeOverAmount)}`,
    );
  }
  logger.info(
    'If these were entered in USD, re-enter them in BDT in the admin (products, variants, shipping methods). Nothing was changed.',
  );
} catch (err) {
  exitCode = 1;
  logger.error({ err: { name: err.name, message: err.message } }, 'currency:audit failed');
} finally {
  await disconnectDatabase().catch(() => {});
}
process.exit(exitCode);
