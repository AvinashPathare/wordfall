import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { drizzle as drizzlePostgresJs } from 'drizzle-orm/postgres-js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { Sql } from 'postgres';
import * as schema from '../../drizzle/schema';

/**
 * Drizzle instance type shared by every server module. Concretely a
 * `PgliteDatabase` in tests (see `test/helpers/pglite.ts`) or a
 * `PostgresJsDatabase` at runtime (postgres-js against `DATABASE_URL`) —
 * both are Postgres-dialect drizzle instances over the same schema, so
 * query-building code written against `Db` works unchanged against either.
 */
export type Db = PgliteDatabase<typeof schema> | PostgresJsDatabase<typeof schema>;

/**
 * Wraps an already-constructed PGlite or postgres-js client in a drizzle
 * instance bound to this app's schema. Never opens a connection itself —
 * callers own client lifecycle (tests own a PGlite instance; production
 * wires a postgres-js client from `DATABASE_URL`, an env-var-only secret
 * per the security constraints — never constructed or read here).
 */
export function createDb(client: PGlite): PgliteDatabase<typeof schema>;
export function createDb(client: Sql): PostgresJsDatabase<typeof schema>;
export function createDb(client: PGlite | Sql): Db {
  return client instanceof PGlite ? drizzlePglite(client, { schema }) : drizzlePostgresJs(client, { schema });
}
