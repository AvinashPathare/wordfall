import { PGlite } from '@electric-sql/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createDb } from '../../src/server/db';
import type { Db } from '../../src/server/db';

/**
 * Fresh in-memory PGlite database with every committed migration applied.
 * Routes through the same `createDb` factory production uses (with a PGlite
 * client instead of postgres-js), so tests exercise the real driver-selection
 * path — not a parallel one.
 */
export async function createTestDb(): Promise<Db> {
  const client = new PGlite();
  const db = createDb(client);
  await migrate(db, { migrationsFolder: new URL('../../drizzle/migrations', import.meta.url).pathname });
  return db;
}
