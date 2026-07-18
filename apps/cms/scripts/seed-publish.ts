import { pathToFileURL } from 'node:url';
import postgres from 'postgres';
import { categories, changesets, words } from '../drizzle/schema';
import { createDb } from '../src/server/db';
import type { Db } from '../src/server/db';
import { publishChangeset } from '../src/server/publish';
import type { PublishDeps } from '../src/server/publish';
import type { Session } from '../src/server/session';

/**
 * seed-publish: CP1's checked-in "seed one publish" step (docs/runbook-
 * content-service.md §4 / final-D-findings.md item 1). Workstream E's CMS
 * UI (which would normally drive a first publish) doesn't exist yet, and
 * `GET /v1/content` 404s until at least one `publishes` row exists — so this
 * script bootstraps staging past that gate using the real `publishChangeset`
 * path (§3.5 / D3), not a synthetic shortcut around it.
 *
 * Idempotent seeding, non-idempotent publishing: the starter category+word
 * are inserted ONLY when `categories` is empty (an editor's real content, or
 * a prior run of this same script, is left untouched — `onConflictDoNothing`
 * is defense-in-depth against a concurrent double-run, not the primary
 * guard). Every run, however, creates a fresh `changesets` row and calls
 * `publishChangeset` against whatever the table state is — so a second run
 * against an already-seeded DB publishes a NEW version (v2, v3, ...) rather
 * than erroring or silently no-op'ing. That's deliberate: CP1 only needs "at
 * least one publish exists," and re-publishing unchanged table state is
 * exactly what re-running an editor's publish action would also do — this
 * script does not try to detect "nothing changed since the last publish."
 *
 * Usage: DATABASE_URL=... pnpm --filter @wordfall/cms exec tsx scripts/seed-publish.ts
 */

/** System publisher session — no human account exists yet (E1 wires Auth.js). */
export const SEED_SESSION: Session = {
  userId: 'seed',
  email: 'seed@system',
  role: 'publisher',
  sso: true,
};

const SEED_CATEGORY_ID = 'animals';
const SEED_WORD_ID = 'animals-001';

/**
 * Seeds a minimal starter category+word when `categories` is empty, then
 * always creates a changeset and publishes the current table state through
 * `publishChangeset`. Content values mirror
 * `packages/content-schema/fixtures/valid.json`'s `animals`/`animals-001`
 * entries — a real, already-schema-valid fixture, not invented content —
 * EXCEPT the category's `enabled` flag, deliberately seeded `false` here
 * (the fixture's is `true`): a one-word category would otherwise trip
 * `validateChangeset`'s pack-size gate and block the first real editor
 * publish after CP1 (see the `enabled: false` inline comment below).
 */
export async function seedPublish(
  db: Db,
  deps: PublishDeps,
): Promise<{ contentVersion: number; etag: string }> {
  const existing = await db.select({ id: categories.id }).from(categories).limit(1);

  if (existing.length === 0) {
    await db
      .insert(categories)
      .values({
        id: SEED_CATEGORY_ID,
        name: 'Animals',
        slug: 'animals',
        emoji: '🐾',
        color: '#4ADE80',
        sortOrder: 1,
        // Seeded disabled: the pack-size gate (`validateChangeset`) blocks
        // any ENABLED category with fewer than 5 enabled words, and this
        // starter category ships with only one. Leaving it disabled means
        // CP1's goal — a `publishes` row exists and `/v1/content` serves —
        // is unaffected (clients filter disabled categories out), while not
        // tripping the gate and blocking the first real editor publish.
        enabled: false,
        locale: 'en',
      })
      .onConflictDoNothing({ target: categories.id });

    await db
      .insert(words)
      .values({
        id: SEED_WORD_ID,
        categoryId: SEED_CATEGORY_ID,
        text: 'ELEPHANT',
        hint: 'The largest land animal, known for its trunk',
        difficulty: 'easy',
        enabled: true,
      })
      .onConflictDoNothing({ target: words.id });
  }

  const [changeset] = await db.insert(changesets).values({ author: SEED_SESSION.email }).returning();
  if (!changeset) throw new Error('seedPublish: insert into changesets returned no row');

  return publishChangeset(db, SEED_SESSION, changeset.id, deps);
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('seed-publish: missing DATABASE_URL');
    process.exitCode = 1;
    return;
  }

  const sql = postgres(url);
  try {
    const db = createDb(sql);
    const result = await seedPublish(db, { purge: async () => {} });
    console.log(`seed-publish: published contentVersion ${result.contentVersion} (etag ${result.etag})`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
}

// Only run when executed directly (`tsx scripts/seed-publish.ts`), not when
// imported by a test module — same guard as tooling/generate-seed.ts /
// smoke-content-service.ts / canary.ts, so importing this file for
// `seedPublish` never opens a real DB connection or triggers a `process.exitCode` side effect.
const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  void main();
}
