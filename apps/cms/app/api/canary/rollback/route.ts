import { createHash, timingSafeEqual } from 'node:crypto';
import { desc } from 'drizzle-orm';
import postgres from 'postgres';
import { publishes } from '../../../../drizzle/schema';
import { createDb } from '../../../../src/server/db';
import type { Db } from '../../../../src/server/db';
import { rollbackTo } from '../../../../src/server/publish';
import type { PurgeClient } from '../../../../src/server/publish';
import type { Session } from '../../../../src/server/session';

/**
 * D4: token-guarded, mechanized canary rollback (§3.2 / plan Task D4) —
 * the other half of the publish canary's round trip (see
 * app/api/canary/publish/route.ts for why an externally callable route
 * exists at all). Always rolls back to the version immediately before the
 * current latest (`rollbackTo(latest - 1)`), never a pointer rewind (§3.5) —
 * a NEW `publishes` row, re-materializing that prior content as `latest + 1`.
 *
 * Requires at least 2 `publishes` rows to exist (a "previous" version to roll
 * back to); responds `409` otherwise rather than calling `rollbackTo` at all.
 */

const CANARY_AUTHOR = 'canary@system';

const CANARY_SESSION: Session = {
  userId: 'canary',
  email: CANARY_AUTHOR,
  role: 'publisher',
  sso: true,
};

/**
 * SHA-256 both sides before `timingSafeEqual` so a length mismatch — which
 * `timingSafeEqual` itself throws on for raw buffers of different length —
 * can never happen (both digests are always 32 bytes) and never leaks
 * anything about the provided token's length via which branch is taken.
 */
function constantTimeEquals(a: string, b: string): boolean {
  const bufA = createHash('sha256').update(a).digest();
  const bufB = createHash('sha256').update(b).digest();
  return timingSafeEqual(bufA, bufB);
}

function isAuthorized(request: Request, token: string): boolean {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer (.+)$/.exec(header);
  if (match === null) return false;
  const provided = match[1];
  if (provided === undefined) return false;
  return constantTimeEquals(provided, token);
}

/**
 * `createHandler(db, token, purge)` — same seam as the publish route's
 * factory (see test/canary-routes.test.ts); `POST` below is the real route
 * wired to env.
 */
export function createHandler(db: Db, token: string, purge: PurgeClient) {
  return async function POST(request: Request): Promise<Response> {
    if (!isAuthorized(request, token)) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const latestTwo = await db
      .select({ contentVersion: publishes.contentVersion })
      .from(publishes)
      .orderBy(desc(publishes.contentVersion))
      .limit(2);

    if (latestTwo.length < 2) {
      return Response.json(
        { error: 'Fewer than 2 publishes exist; nothing to roll back to.' },
        { status: 409 },
      );
    }

    const latest = latestTwo[0]!.contentVersion;
    const { contentVersion } = await rollbackTo(db, CANARY_SESSION, latest - 1, { purge });

    return Response.json({ contentVersion });
  };
}

/** Lazily builds the production `Db` from `DATABASE_URL` — same pattern as app/v1/content/route.ts. */
function buildDefaultDb(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) {
    return undefined as unknown as Db;
  }
  return createDb(postgres(url));
}

/**
 * No-op for now — see app/api/canary/publish/route.ts's `defaultPurge` for
 * the full rationale (CP1 owns the real Cloudflare purge client).
 * TODO(CP1): replace with the real Cloudflare purge client.
 */
const defaultPurge: PurgeClient = async () => {};

const defaultDb = buildDefaultDb();
const defaultToken = process.env.CANARY_TOKEN ?? '';

export const POST = createHandler(defaultDb, defaultToken, defaultPurge);
