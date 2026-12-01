import { getDatabaseName } from '../config/env.js';

/**
 * Safety check for scripts that write development data (`npm run seed:dev`). It refuses
 * unless every one of these holds, so a typo, a copied production URI or a forgotten .env
 * edit can never reach Atlas, production or an unknown server:
 * - NODE_ENV is `development` (never `production`, never `test`);
 * - the URI is a plain `mongodb://` URI (not `mongodb+srv://`, which is always remote/DNS);
 * - every host in it is the local machine (localhost, 127.0.0.1 or ::1);
 * - the operator typed the database name back (`--confirm-local-db=<name>`).
 * Messages name the problem, never the URI or its credentials.
 */

export class UnsafeDatabaseError extends Error {
  name = 'UnsafeDatabaseError';
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/** Host names of a mongodb:// URI, without credentials or ports ([] if it cannot be parsed). */
export function uriHosts(uri) {
  const authority = /^mongodb(?:\+srv)?:\/\/([^/?]*)/.exec(uri)?.[1];
  if (!authority) return [];
  const hostList = authority.slice(authority.lastIndexOf('@') + 1);
  return hostList
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)
    .map((h) => (h.startsWith('[') ? h.slice(1, h.indexOf(']')) : h.replace(/:\d+$/, '')));
}

/** The value of `--confirm-local-db=<name>` in `argv`, or null. */
export const confirmedDatabase = (argv) =>
  argv.find((a) => a.startsWith('--confirm-local-db='))?.slice('--confirm-local-db='.length) ??
  null;

/**
 * @param {{ uri: string, nodeEnv: string, confirm: string | null }} input
 * @returns {{ database: string, hosts: string[] }} what was verified (safe to print)
 */
export function assertLocalDevDatabase({ uri, nodeEnv, confirm }) {
  if (nodeEnv !== 'development') {
    throw new UnsafeDatabaseError(
      `Refusing: NODE_ENV must be "development" (got "${nodeEnv}"). Development data is ` +
        'never written to test or production environments.',
    );
  }
  if (!/^mongodb:\/\//.test(uri)) {
    throw new UnsafeDatabaseError(
      'Refusing: MONGODB_URI must be a mongodb:// URI to a local server. mongodb+srv:// ' +
        '(Atlas and other hosted clusters) is never seeded with development data.',
    );
  }
  const hosts = uriHosts(uri);
  if (!hosts.length || hosts.some((h) => !LOCAL_HOSTS.has(h))) {
    throw new UnsafeDatabaseError(
      'Refusing: every host in MONGODB_URI must be localhost, 127.0.0.1 or ::1. ' +
        'Development data is only written to a MongoDB running on this machine.',
    );
  }
  const database = getDatabaseName(uri);
  if (!database) {
    throw new UnsafeDatabaseError('Refusing: MONGODB_URI has no database name.');
  }
  if (confirm !== database) {
    throw new UnsafeDatabaseError(
      `Refusing: confirm the target by re-running with --confirm-local-db=${database}` +
        (confirm ? ` (got "${confirm}")` : '') +
        '. Nothing was changed.',
    );
  }
  return { database, hosts };
}
