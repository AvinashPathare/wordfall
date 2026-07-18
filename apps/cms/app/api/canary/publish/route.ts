import { desc, eq } from 'drizzle-orm';
import postgres from 'postgres';
import { CANARY_AUTHOR, CANARY_SESSION, isAuthorized } from '../../../../src/server/canary-auth';
import { categories, changesets, words } from '../../../../drizzle/schema';
import { createDb } from '../../../../src/server/db';
import type { Db } from '../../../../src/server/db';
import { publishChangeset } from '../../../../src/server/publish';
import type { PurgeClient } from '../../../../src/server/publish';

/**
 * D4: token-guarded, mechanized canary publish (§3.2 / plan Task D4). This
 * is the ONLY externally callable publish path in the system — the CMS's
 * editor-facing publish flow is a server action reachable only from an
 * authenticated SSO session, never over a plain HTTP call — so the scheduled
 * publish canary (tooling/canary.ts, `.github/workflows/canary.yml`) uses
 * this route as its trigger instead.
 *
 * Touches ONLY the reserved `id: 'canary'` category, created `enabled: false`
 * and kept that way forever (players must never see it): its single word's
 * `hint` is bumped to the current ISO timestamp and the resulting table
 * state is published exactly the way an editor's publish would be, through
 * the same `publishChangeset` (§3.5 / D3) — proving the real publish path
 * end-to-end, not a synthetic shortcut around it.
 *
 * Seed-on-first-use: the canary category, its one word, and the changeset
 * that publishes them are created the first time this route ever runs and
 * reused (looked up, never re-inserted) on every call after that, so
 * repeated canary runs neither pile up rows nor require manual provisioning.
 */

export const CANARY_CATEGORY_ID = 'canary';
export const CANARY_WORD_ID = 'canary-word';

/** Reserved canary category: seeded once, and re-asserted `enabled: false` on every call. */
async function ensureCanaryCategory(db: Db): Promise<void> {
  await db
    .insert(categories)
    .values({
      id: CANARY_CATEGORY_ID,
      name: 'Canary',
      slug: 'canary',
      emoji: '🐤',
      color: '#000000',
      sortOrder: -1,
      enabled: false,
      locale: 'en',
    })
    .onConflictDoUpdate({ target: categories.id, set: { enabled: false } });
}

/** Reserved canary word: `hint` bumped to `hint` on every call (create or update), always `enabled: false`. */
async function ensureCanaryWord(db: Db, hint: string): Promise<void> {
  await db
    .insert(words)
    .values({
      id: CANARY_WORD_ID,
      categoryId: CANARY_CATEGORY_ID,
      text: 'CANARY',
      hint,
      difficulty: 'easy',
      enabled: false,
    })
    .onConflictDoUpdate({ target: words.id, set: { hint, enabled: false } });
}

/**
 * Reuses the changeset a prior canary run already created (looked up by its
 * fixed `author`), or creates it on first use. `changesets.author` has no
 * unique constraint, so this is a lookup-then-insert rather than a DB-level
 * upsert — safe here because the canary route is the only writer of rows
 * authored by `CANARY_AUTHOR`.
 */
async function ensureCanaryChangeset(db: Db): Promise<number> {
  const [existing] = await db
    .select({ id: changesets.id })
    .from(changesets)
    .where(eq(changesets.author, CANARY_AUTHOR))
    .orderBy(desc(changesets.id))
    .limit(1);
  if (existing) return existing.id;

  const [row] = await db.insert(changesets).values({ author: CANARY_AUTHOR }).returning();
  if (!row) throw new Error('canary publish: failed to create the canary changeset');
  return row.id;
}

/**
 * `createHandler(db, token, purge)` is the seam tests use to inject a
 * PGlite-backed `Db`, a known token, and a fake purge (see
 * test/canary-routes.test.ts); `POST` below is the real route wired to env.
 */
export function createHandler(db: Db, token: string, purge: PurgeClient) {
  return async function POST(request: Request): Promise<Response> {
    if (!isAuthorized(request, token)) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const publishedAt = new Date();
    await ensureCanaryCategory(db);
    await ensureCanaryWord(db, publishedAt.toISOString());
    const changesetId = await ensureCanaryChangeset(db);

    const { contentVersion } = await publishChangeset(db, CANARY_SESSION, changesetId, {
      purge,
      now: () => publishedAt,
    });

    return Response.json({ contentVersion });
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
 * No-op for now. The real Cloudflare purge client is wired as part of CP1's
 * env/deployment setup (see the runbook's Cloudflare purge section) — a
 * cloud-credentialed integration this workstream is explicitly barred from
 * building against real infrastructure (plan's local-first execution
 * constraint). Until then, a canary publish updates the DB and the public
 * `/v1/content` route (which reads straight from the DB) but does not itself
 * bust any CDN cache.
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
