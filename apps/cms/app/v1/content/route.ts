import { desc } from 'drizzle-orm';
import { publishes } from '../../../drizzle/schema';
import type { Db } from '../../../src/server/db';
import { getDefaultDb } from '../../../src/server/default-db';
import { etagFor } from '../../../src/server/publish';

/**
 * §3.5 / plan Task D3: public, CDN-cached read path for the currently
 * published content snapshot. Serves the latest `publishes` row's exact
 * `payloadBody` text (never re-serialized — byte-identical to what was
 * sha'd at publish time), with `ETag`/`Cache-Control`/304 semantics.
 *
 * `createHandler(db)` is the seam tests use to inject a PGlite-backed `Db`
 * (see test/content-route.test.ts); `GET` below is the real route.
 *
 * E6 (folded from E1 review): the exported `GET` now sources its default
 * `db` from the shared, single-connection-safe `getDefaultDb()`
 * (`src/server/default-db.ts`) instead of this file's own independent
 * postgres-js client. `@electric-sql/pglite-socket`'s `PGLiteSocketServer`
 * (the E2E harness's DB) is fundamentally single-connection — see
 * `default-db.ts`'s own docstring for the full incident this fixes — so this
 * route, and the two canary routes (`app/api/canary/publish/route.ts`,
 * `app/api/canary/rollback/route.ts`), all now share that one client instead
 * of each independently memoizing their own. `createHandler`'s factory seam
 * is unchanged; only this file's DEFAULT wiring moved.
 */
export function createHandler(db: Db) {
  return async function GET(request: Request): Promise<Response> {
    const [latest] = await db.select().from(publishes).orderBy(desc(publishes.contentVersion)).limit(1);

    if (!latest) {
      return Response.json({ error: 'No content has been published yet.' }, { status: 404 });
    }

    const etag = etagFor(latest.contentVersion, latest.payloadSha);

    if (request.headers.get('if-none-match') === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': 'public, max-age=300',
        },
      });
    }

    return new Response(latest.payloadBody, {
      status: 200,
      headers: {
        ETag: etag,
        'Cache-Control': 'public, max-age=300',
        'Content-Type': 'application/json',
      },
    });
  };
}

/**
 * Builds (or, after the first successful call, returns the already-built)
 * production `Db` from `DATABASE_URL` — the shared `default-db.ts` client
 * every other `DATABASE_URL`-backed server module now uses (see this file's
 * module docstring). Throws a named `Error('DATABASE_URL is not set')` when
 * the var is absent, rather than silently handing back an unusable value —
 * a bare `TypeError: Cannot read properties of undefined (reading 'select')`
 * at request time told an operator nothing about *why*.
 *
 * Re-exported under its ORIGINAL name (`buildDefaultDb`, this file's own
 * pre-E6 export) purely so `test/content-route.test.ts`'s existing
 * "DATABASE_URL is not set" test — asserting this exact throw, by this exact
 * name, unmodified by this migration — keeps passing: its behavior (build-
 * or-throw a `Db`) is identical to the function it replaces, just now
 * memoized in the shared module instead of a second, independent cache
 * local to this file.
 */
export const buildDefaultDb = getDefaultDb;

export const GET = (request: Request): Promise<Response> => createHandler(getDefaultDb())(request);
