import { desc } from 'drizzle-orm';
import postgres from 'postgres';
import { publishes } from '../../../../drizzle/schema';
import { CANARY_SESSION, isAuthorized } from '../../../../src/server/canary-auth';
import { createDb } from '../../../../src/server/db';
import type { Db } from '../../../../src/server/db';
import { rollbackTo } from '../../../../src/server/publish';
import type { PurgeClient } from '../../../../src/server/publish';

/**
 * D4: token-guarded, mechanized canary rollback (§3.2 / plan Task D4) —
 * the other half of the publish canary's round trip (see
 * app/api/canary/publish/route.ts for why an externally callable route
 * exists at all).
 *
 * Conditional rollback (amended 2026-07-18, stakeholder-approved). The
 * original design called `rollbackTo(latest - 1)` positionally — but "the
 * version right before latest" can be a real editor publish that landed
 * concurrently with the canary run, not the canary's own prior content, and
 * a positional rollback would silently revert it. The request body now
 * carries `{ ifLatestIs: number }` — the `contentVersion` this same canary
 * run's own `POST /api/canary/publish` call returned. Only when the current
 * latest publish still equals that value (nothing has been published since)
 * does this route roll back at all, via `rollbackTo(ifLatestIs - 1, ...)`
 * (still never a pointer rewind, §3.5 — a new row). Otherwise something else
 * is latest now (an editor, or a concurrent canary run) — the canary's
 * `enabled: false` content was never player-visible in the first place, so
 * there is nothing to undo: responds `{ skipped: true }` without touching
 * `publishes` or calling `rollbackTo` at all.
 *
 * (E0) The "is `ifLatestIs` still latest" check itself now happens
 * INSIDE `rollbackTo`'s own transaction (`deps.ifLatestIs`, `SELECT ... FOR
 * UPDATE`), not here. This route used to pre-read `latest` and compare it
 * before ever opening a transaction — a millisecond-scale TOCTOU window in
 * which a publish landing between that read and the write would go
 * undetected, letting a stale rollback proceed exactly like the race this
 * whole mechanism exists to prevent. Passing `ifLatestIs` straight through
 * closes that window; this route no longer makes the skip/proceed decision
 * itself, it only relays whatever `rollbackTo` decided.
 *
 * Still requires at least 2 `publishes` rows when the versions DO match (a
 * "previous" version to roll back to exists); responds `409` in that case
 * instead. That length check is still done with a route-level pre-read, but
 * — unlike the skip decision — this is safe: `publishes` is insert-only, so
 * "at least 2 rows exist" can only ever become MORE true between the
 * pre-read and the transaction, never less. A missing/invalid JSON body (no
 * `ifLatestIs` integer) → `400`, checked after the token guard but before
 * any DB read.
 */

/** Narrows an untrusted parsed JSON body down to its `ifLatestIs` field, or `undefined` if absent/wrong-typed. */
function parseIfLatestIs(body: unknown): number | undefined {
  if (body === null || typeof body !== 'object') return undefined;
  const value = (body as Record<string, unknown>).ifLatestIs;
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined;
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

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return Response.json({ error: 'Missing or invalid JSON body.' }, { status: 400 });
    }

    const ifLatestIs = parseIfLatestIs(rawBody);
    if (ifLatestIs === undefined) {
      return Response.json(
        { error: 'Missing or invalid "ifLatestIs" (expected an integer).' },
        { status: 400 },
      );
    }

    // Used ONLY for the `409` "too little history" status below — never to
    // decide whether a rollback proceeds. That decision is made
    // authoritatively inside `rollbackTo`'s own transaction via
    // `ifLatestIs`; see the docstring above for why a route-level pre-read
    // is safe here but was NOT safe for the skip/proceed decision it used to
    // gate.
    const latestTwo = await db
      .select({ contentVersion: publishes.contentVersion })
      .from(publishes)
      .orderBy(desc(publishes.contentVersion))
      .limit(2);

    if (latestTwo[0]?.contentVersion === ifLatestIs && latestTwo.length < 2) {
      return Response.json(
        { error: 'Fewer than 2 publishes exist; nothing to roll back to.' },
        { status: 409 },
      );
    }

    const result = await rollbackTo(db, CANARY_SESSION, ifLatestIs - 1, { purge, ifLatestIs });

    if ('skipped' in result) {
      // Something else is latest now (an editor publish, or a concurrent
      // canary run) — a rollback here would revert whatever superseded the
      // canary instead of undoing the canary's own, never-visible content.
      // Nothing to undo, so skip.
      return Response.json({ skipped: true });
    }

    return Response.json({ contentVersion: result.contentVersion });
  };
}

/**
 * Builds the production `Db` from `DATABASE_URL` — same pattern (and same
 * fail-loud rationale) as `app/v1/content/route.ts`'s `buildDefaultDb`.
 * Throws `Error('DATABASE_URL is not set')` instead of silently returning an
 * unusable value; exported for direct unit-testability.
 */
export function buildDefaultDb(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set');
  }
  return createDb(postgres(url));
}

/**
 * No-op for now — see app/api/canary/publish/route.ts's `defaultPurge` for
 * the full rationale (CP1 owns the real Cloudflare purge client).
 * TODO(CP1): replace with the real Cloudflare purge client.
 */
const defaultPurge: PurgeClient = async () => {};

/** Lazily built (see `app/v1/content/route.ts`'s `getDefaultDb` for why) and memoized. */
let cachedDefaultDb: Db | undefined;
function getDefaultDb(): Db {
  if (!cachedDefaultDb) {
    cachedDefaultDb = buildDefaultDb();
  }
  return cachedDefaultDb;
}

const defaultToken = process.env.CANARY_TOKEN ?? '';

export const POST = (request: Request): Promise<Response> =>
  createHandler(getDefaultDb(), defaultToken, defaultPurge)(request);
