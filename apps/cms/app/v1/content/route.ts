import { desc } from 'drizzle-orm';
import postgres from 'postgres';
import { publishes } from '../../../drizzle/schema';
import { createDb } from '../../../src/server/db';
import type { Db } from '../../../src/server/db';
import { etagFor } from '../../../src/server/publish';

/**
 * §3.5 / plan Task D3: public, CDN-cached read path for the currently
 * published content snapshot. Serves the latest `publishes` row's exact
 * `payloadBody` text (never re-serialized — byte-identical to what was
 * sha'd at publish time), with `ETag`/`Cache-Control`/304 semantics.
 *
 * `createHandler(db)` is the seam tests use to inject a PGlite-backed `Db`
 * (see test/content-route.test.ts); `GET` below is the real route wired to
 * `defaultDb`.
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
 * Builds the production `Db` from `DATABASE_URL` (a deployment-only env var
 * — see security constraints; never read anywhere else). Throws a named
 * `Error('DATABASE_URL is not set')` when the var is absent, rather than
 * silently handing back an unusable value — a bare `TypeError: Cannot read
 * properties of undefined (reading 'select')` at request time told an
 * operator nothing about *why*.
 *
 * Exported so this failure mode is directly unit-testable (see
 * test/content-route.test.ts) without needing a real DATABASE_URL.
 */
export function buildDefaultDb(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set');
  }
  return createDb(postgres(url));
}

/**
 * `defaultDb` itself is built lazily, on first request, not at module import
 * — importing this module (as every test does, via `createHandler`) must
 * never throw just because the test process has no `DATABASE_URL`. Only
 * calling `GET` for real (production, with no `DATABASE_URL` set) hits
 * `buildDefaultDb`'s throw. Memoized so a real deployment only opens one
 * postgres-js client, not one per request.
 */
let cachedDefaultDb: Db | undefined;
function getDefaultDb(): Db {
  if (!cachedDefaultDb) {
    cachedDefaultDb = buildDefaultDb();
  }
  return cachedDefaultDb;
}

export const GET = (request: Request): Promise<Response> => createHandler(getDefaultDb())(request);
