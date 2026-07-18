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
 *
 * E6 addendum: the cache lives on `globalThis`, not a plain module-scoped
 * `let`. Next.js's dev server compiles Route Handlers (`app/**\/route.ts`)
 * into a SEPARATE module graph from the page/Server-Action tree —
 * `import`ing "the same" `default-db.ts` by path from a route handler does
 * NOT guarantee the same module instance/closure is reused
 * (`app/(cms)/categories/page.tsx`'s own docstring documents this exact
 * hazard for a different route: "a brand-new Next.js route entry gets its
 * own module graph, hence its own independent default-db.ts singleton").
 * A module-scoped `let cachedDb` therefore still let a route handler's own
 * copy of this module open a SECOND connection alongside the one already
 * warmed by an earlier page render/Server Action in the same browser
 * session — reproduced by `e2e/publish-flow.spec.ts` (E6), the first E2E
 * spec in this suite to ever exercise a Route Handler (`GET /v1/content`)
 * after other DB activity had already happened in the same run. `globalThis`
 * is one Node.js-process-wide object regardless of how many separate module
 * graphs load this file, so keying the cache there makes "the ONE shared
 * client" hold across that boundary too, not just within a single module
 * graph. Harmless in production (one process either way) and in every unit
 * test (`test/helpers/pglite.ts` never calls this function — every unit test
 * injects its own PGlite `Db` directly).
 */
declare global {
  // `declare global` augmentation requires `var`, not `let`/`const`.
  var __wordfallDefaultDb: Db | undefined;
}

export function getDefaultDb(): Db {
  if (!globalThis.__wordfallDefaultDb) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error('DATABASE_URL is not set');
    }
    globalThis.__wordfallDefaultDb = createDb(postgres(url, { max: 1 }));
  }
  return globalThis.__wordfallDefaultDb;
}
