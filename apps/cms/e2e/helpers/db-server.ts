import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { fileURLToPath } from 'node:url';

/**
 * E1 spike result (see task report): `@electric-sql/pglite-socket` serves
 * Drizzle's `postgres-js` driver end-to-end (connect, migrate, select) —
 * proven directly against this repo's real migrations. This module is the
 * production use of that spike: a real Postgres wire-protocol server backed
 * by an in-memory PGlite instance, so `next dev` (which only speaks
 * postgres-js, never PGlite directly) can run against it exactly like it
 * would run against Neon/Railway in staging/prod.
 *
 * Fixed (not OS-assigned) port: `playwright.config.ts`'s `webServer.env`
 * must know `DATABASE_URL` before `globalSetup` (which starts this server)
 * has even run — Playwright resolves `webServer.env` at config-parse time,
 * before `globalSetup` executes, so the port can't be communicated
 * dynamically between the two. A fixed high port is a fine trade-off for
 * this local-only, single-run-at-a-time harness.
 */
export const E2E_DB_PORT = 55432;

/** Matches the E2E harness contract other tasks build on (plan Task E1 interfaces). No credentials needed — see this module's `startDbServer` docstring. */
export const E2E_DATABASE_URL = `postgres://localhost:${E2E_DB_PORT}/main`;

const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle/migrations', import.meta.url));

export interface DbServerHandle {
  stop(): Promise<void>;
}

/**
 * Boots an in-memory PGlite instance, applies every committed migration
 * in-process (via `drizzle-orm/pglite/migrator` — the same driver
 * `test/helpers/pglite.ts` uses for unit tests, just without a socket layer
 * on top), then serves that already-migrated instance over a real TCP
 * Postgres wire-protocol socket on `port` so `next dev` can connect to it
 * with a normal `postgres://` `DATABASE_URL` via postgres-js.
 */
export async function startDbServer(port: number = E2E_DB_PORT, host = '127.0.0.1'): Promise<DbServerHandle> {
  const pg = await PGlite.create();
  await pg.waitReady;

  const db = drizzle(pg);
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

  const server = new PGLiteSocketServer({ db: pg, port, host });
  await server.start();

  return {
    async stop() {
      await server.stop();
      await pg.close();
    },
  };
}
