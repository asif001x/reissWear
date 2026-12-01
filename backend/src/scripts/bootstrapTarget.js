import { getDatabaseName } from '../config/env.js';
import {
  UnsafeDatabaseError,
  assertLocalDevDatabase,
  confirmedDatabase,
  uriHosts,
} from './localDatabaseGuard.js';

/**
 * Which database `admin:bootstrap` may write to. Checked before any connection opens.
 *
 * - **Default (local):** the `seed:dev` guard: NODE_ENV=development, a plain mongodb:// URI
 *   whose every host is localhost/127.0.0.1/::1, and `--confirm-local-db=<name>`.
 * - **Remote (`--allow-remote`, e.g. MongoDB Atlas):** an explicit opt-in for the operator's
 *   own database. Requires `--confirm-db=<name>` repeating the database name exactly; refuses
 *   NODE_ENV=test and a URI without a database name. Without the flag a remote URI is always
 *   refused, so a copied or forgotten URI cannot be written to by accident.
 *
 * Messages name the database and hosts, never the URI or its credentials.
 * @param {{ uri: string, nodeEnv: string, argv: string[] }} input
 * @returns {{ database: string, hosts: string[], remote: boolean }}
 */
export function assertBootstrapTarget({ uri, nodeEnv, argv }) {
  if (!argv.includes('--allow-remote')) {
    const local = assertLocalDevDatabase({ uri, nodeEnv, confirm: confirmedDatabase(argv) });
    return { ...local, remote: false };
  }
  if (nodeEnv === 'test') {
    throw new UnsafeDatabaseError('Refusing: NODE_ENV=test. Nothing was changed.');
  }
  if (!/^mongodb(\+srv)?:\/\//.test(uri ?? '')) {
    throw new UnsafeDatabaseError('Refusing: MONGODB_URI is not a MongoDB connection string.');
  }
  const hosts = uriHosts(uri);
  const database = getDatabaseName(uri);
  if (!hosts.length || !database) {
    throw new UnsafeDatabaseError(
      'Refusing: MONGODB_URI must name a host and a database (…/<database>?…). Nothing was changed.',
    );
  }
  const confirm =
    argv.find((a) => a.startsWith('--confirm-db='))?.slice('--confirm-db='.length) ?? null;
  if (confirm !== database) {
    throw new UnsafeDatabaseError(
      `Refusing: this writes to the REMOTE database "${database}" on ${hosts.join(', ')}. ` +
        `To confirm, re-run with --allow-remote --confirm-db=${database}` +
        (confirm ? ` (got "${confirm}")` : '') +
        '. Nothing was changed.',
    );
  }
  return { database, hosts, remote: true };
}
