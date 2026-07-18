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
 * Lazily builds the production `Db` from `DATABASE_URL` (a deployment-only
 * env var — see security constraints; never read anywhere else). Returns
 * `undefined` when the var is absent instead of throwing, so importing this
 * module never fails at import time: tests only ever call `createHandler`
 * with their own PGlite-backed `Db` and never touch `defaultDb`, and
 * production always sets `DATABASE_URL` before a request can arrive. If `GET`
 * below is ever actually invoked without it set, the failure surfaces at
 * request time instead (undefined has no `.select`), which is the correct
 * place for that failure to be visible.
 */
function buildDefaultDb(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) {
    return undefined as unknown as Db;
  }
  return createDb(postgres(url));
}

const defaultDb = buildDefaultDb();

export const GET = createHandler(defaultDb);
