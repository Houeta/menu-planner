import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';

import { getEnv } from '@/lib/env';
import * as schema from './schema';

/**
 * Database handle.
 *
 * SQLite ignores foreign keys unless `PRAGMA foreign_keys` is enabled per
 * connection, and this schema leans on ON DELETE CASCADE (dropping a dish must
 * drop its ingredient lines). `getDb()` therefore enables the pragma exactly
 * once and every caller awaits it — a fire-and-forget pragma at import time
 * would race the first query.
 *
 * The app is single-process by design (SPEC §14), so one shared connection is
 * the right shape.
 */

export type Database = LibSQLDatabase<typeof schema>;

const FILE_URL_PREFIX = 'file:';

/** libSQL will not create the directory for a file database; do it here. */
function ensureDatabaseDirectory(url: string): void {
  if (!url.startsWith(FILE_URL_PREFIX)) return;
  const path = url.slice(FILE_URL_PREFIX.length);
  if (path.length === 0 || path === ':memory:') return;
  mkdirSync(dirname(path), { recursive: true });
}

let clientInstance: Client | null = null;
let databaseInstance: Database | null = null;
let readyPromise: Promise<Database> | null = null;

function connect(): { client: Client; database: Database } {
  if (clientInstance !== null && databaseInstance !== null) {
    return { client: clientInstance, database: databaseInstance };
  }

  const url = getEnv().DATABASE_URL;
  ensureDatabaseDirectory(url);

  clientInstance = createClient({ url });
  databaseInstance = drizzle(clientInstance, { schema });
  return { client: clientInstance, database: databaseInstance };
}

/** The raw libSQL client, for pragmas and migrations. */
export function getClient(): Client {
  return connect().client;
}

/**
 * The Drizzle handle, with referential integrity guaranteed to be on.
 * Every service function starts with `const db = await getDb()`.
 */
export function getDb(): Promise<Database> {
  readyPromise ??= (async () => {
    const { client, database } = connect();
    await client.execute('PRAGMA foreign_keys = ON');
    return database;
  })();
  return readyPromise;
}

/** Closes the connection. Only for scripts and tests; the server keeps it open. */
export function closeDb(): void {
  clientInstance?.close();
  clientInstance = null;
  databaseInstance = null;
  readyPromise = null;
}

export { schema };
