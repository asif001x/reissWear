// Creates the FIRST Super Admin of a database, interactively. See superAdminBootstrap.js for
// the account rules and bootstrapTarget.js for the database checks.
//   local (default):  npm run admin:bootstrap -w backend -- --confirm-local-db=<database>
//   remote (Atlas):   npm run admin:bootstrap -w backend -- --allow-remote --confirm-db=<database>
//
// Before anything connects, it refuses unless:
// - the target passes assertBootstrapTarget(): without --allow-remote only a local
//   development database (localhost/127.0.0.1/::1, never mongodb+srv://); with it, the
//   database name typed in --confirm-db must match MONGODB_URI exactly;
// - it runs in an interactive terminal: the password is typed at a hidden prompt, never taken
//   from arguments, environment variables, files or a pipe.
// It never runs on server startup, has no API endpoint, prints no password, and changes
// nothing but the one new account and its audit entry.

if (process.env.NODE_ENV === 'test') {
  process.stderr.write('admin:bootstrap does not run with NODE_ENV=test. Nothing was changed.\n');
  process.exit(1);
}

const { env } = await import('../config/env.js');
const { UnsafeDatabaseError } = await import('./localDatabaseGuard.js');
const { assertBootstrapTarget } = await import('./bootstrapTarget.js');

const out = (line = '') => process.stdout.write(`${line}\n`);
const fail = (message) => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

let target;
try {
  target = assertBootstrapTarget({
    uri: env.MONGODB_URI,
    nodeEnv: env.NODE_ENV,
    argv: process.argv.slice(2),
  });
} catch (err) {
  if (!(err instanceof UnsafeDatabaseError)) throw err;
  fail(err.message);
}
if (!process.stdin.isTTY || !process.stdout.isTTY) {
  fail(
    'Refusing: run this in an interactive terminal (PowerShell, Windows Terminal, the VS Code ' +
      'terminal). The password is only read from a hidden prompt. Nothing was changed.',
  );
}

const { ask, askHidden, PromptCancelled } = await import('./terminalPrompt.js');
const { BootstrapError, bootstrapSuperAdmin, parseBootstrapInput } =
  await import('./superAdminBootstrap.js');
const { createLogger } = await import('../config/logger.js');
const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
// Connection messages only (database name and host, never the URI or credentials).
const logger = createLogger({ level: 'warn', pretty: true });

let exitCode = 0;
try {
  // Connect first, so nobody types a password for a database that is not running.
  if (!(await connectDatabase({ retry: false, logger }))) {
    throw new BootstrapError(
      target.remote
        ? 'Could not connect to the remote MongoDB (see the error above). Check MONGODB_URI and ' +
            'that this IP address is allowed in Atlas → Network Access. Nothing was changed.'
        : 'Could not connect to the local MongoDB (see the error above). Start the local ' +
            'replica set first (README → "Local MongoDB & development data"). Nothing was changed.',
    );
  }
  out(
    target.remote
      ? `Create the first Super Admin in the REMOTE database "${target.database}" on ${target.hosts.join(', ')}.`
      : `Create the first Super Admin in the local database "${target.database}".`,
  );
  out('The password is not shown while you type.');
  out();
  const input = parseBootstrapInput({
    name: await ask('Full name: '),
    email: (await ask('Email: ')).toLowerCase(),
    password: await askHidden('Password (min. 8 characters): '),
    confirmPassword: await askHidden('Repeat the password: '),
  });
  const created = await bootstrapSuperAdmin(input);
  out();
  out(`Super Admin created: ${created.email} (active, role super_admin).`);
  out(`Sign in at ${env.CLIENT_URL}/admin/login`);
} catch (err) {
  exitCode = 1;
  if (err instanceof BootstrapError) process.stderr.write(`${err.message}\n`);
  else if (err instanceof PromptCancelled)
    process.stderr.write('Cancelled. Nothing was changed.\n');
  // Unexpected errors: the type only (a message could echo input).
  else process.stderr.write(`Failed (${err?.name ?? 'Error'}). Nothing was created.\n`);
} finally {
  await disconnectDatabase().catch(() => {});
}
process.exit(exitCode);
