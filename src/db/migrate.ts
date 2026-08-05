import { migrate } from 'drizzle-orm/libsql/migrator';

import { closeDb, getDb } from './client';

/**
 * Applies pending migrations. Run explicitly:
 *   npm run db:migrate
 * or, in Docker, as the one-shot `migrate` compose service.
 *
 * SPEC §1 forbids applying migrations from inside the running app, so this stays
 * a standalone entry point.
 */
const MIGRATIONS_FOLDER = 'src/db/migrations';

async function main(): Promise<void> {
  const db = await getDb();
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  console.warn('Migrations applied.');
}

try {
  await main();
} catch (error) {
  console.error('Migration failed:', error);
  process.exitCode = 1;
} finally {
  closeDb();
}
