import postgres from 'postgres';
import { createDb } from './db';
import type { Db } from './db';

/**
 * The ONE shared, lazily-built, memoized postgres-js `Db` every `DATABASE_URL`-
 * backed E1+ server module (`auth.ts`, `session.ts`, `actions/profiles.ts`,
 * and future editor server actions) uses.
 *
 * Deliberately a single shared client, not one built independently per
 * module — which is the D-workstream route handlers' existing pattern (see
 * e.g. `app/v1/content/route.ts`'s own local `getDefaultDb`) and was this
 * module's first draft too. That works fine against real Postgres, but
 * broke against the Playwright e2e harness's PGlite-socket server
 * (`e2e/helpers/db-server.ts`): PGlite is fundamentally single-connection,
 * and `@electric-sql/pglite-socket`'s `PGLiteSocketServer` — the class this
 * app uses — does not multiplex several simultaneous client connections by
 * default (that needs its CLI's `-m`/`--max-connections` flag, which the
 * programmatic class doesn't expose). Two independently-memoized
 * postgres-js clients both holding a connection open at once (e.g. one
 * opened by the dev-login `authorize` callback, a second by the very next
 * request's `getSession()`) reproducibly reset each other's connection —
 * confirmed in isolation during E1 (see the task report's E2E section)
 * before this consolidation fixed it. `max: 1` on top of that, so this one
 * client never itself pools beyond a single connection either. Both
 * constraints are harmless against a real multi-connection Postgres
 * (Neon/Railway) in staging/prod — this is strictly more conservative than
 * necessary there, not a correctness compromise.
 */
let cachedDb: Db | undefined;
export function getDefaultDb(): Db {
  if (!cachedDb) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error('DATABASE_URL is not set');
    }
    cachedDb = createDb(postgres(url, { max: 1 }));
  }
  return cachedDb;
}
