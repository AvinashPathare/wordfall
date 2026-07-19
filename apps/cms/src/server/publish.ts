import { desc, eq, sql } from 'drizzle-orm';
import { auditLog, categories, changesets, publishes, words } from '../../drizzle/schema';
import type { Db } from './db';
import { HttpError, requireRole } from './guards';
import { MaterializeError, materialize, serializeSnapshot } from './materialize';
import type { ContentSnapshot } from '@wordfall/content-schema';
import { parseSnapshot } from '@wordfall/content-schema';
import type { Session } from './session';

/**
 * D3: transactional publish + rollback (§3.5 / plan Task D3). Both entry
 * points are publisher-guarded, write exactly one new `publishes` row inside
 * a single `db.transaction`, and fire the CDN purge only after that
 * transaction has committed — a rejected/invalid payload therefore leaves
 * zero rows behind (guard failures don't even open a transaction; a
 * `MaterializeError` inside one rolls it back).
 */

export const CONTENT_PATH = '/v1/content';

/** Fires a CDN purge for `path` (D4/CP1 wire the real Cloudflare client; tests inject a fake). */
export type PurgeClient = (path: string) => Promise<void>;

export interface PublishDeps {
  purge: PurgeClient;
  /** Injectable clock (tests only); defaults to `() => new Date()`. */
  now?: () => Date;
  /**
   * E6: applies `changesetId`'s `changeset_items` patches to `categories`/
   * `words` — called as the FIRST step inside `publishChangeset`'s
   * transaction, before it reads table state for `materialize`, so the
   * snapshot this publish produces reflects the patches, not the pre-patch
   * tables. Optional and additive: the canary route
   * (`app/api/canary/publish/route.ts`) and `scripts/seed-publish.ts` pass no
   * `applyPatches` at all — they write `categories`/`words` directly
   * themselves (the plan Global Constraint's other named exception to "only
   * `publishChangeset` writes those tables") and republish current table
   * state exactly as `publishChangeset` always has, so their behavior (and
   * their existing tests) is completely unchanged by this field's addition.
   * The real editor publish path (`src/server/actions/review.ts`'s
   * `publish`) is the one caller that supplies it, always
   * `applyChangesetPatches` (`./apply-patches.ts`).
   *
   * Deliberately a hook on `PublishDeps`, not a parameter `publishChangeset`
   * always calls unconditionally: the status-flow decision of WHETHER a
   * changeset's patches should be applied at all (only a clean, in_review
   * changeset with no blocking findings) belongs to the E6 action layer
   * (plan Global Constraint: "Status flow ... enforced in E6 server actions,
   * NEVER inside `publishChangeset`"), not to this module, which has no
   * concept of changeset status or validation findings at all.
   */
  applyPatches?: (tx: Db, changesetId: number) => Promise<void>;
  /**
   * When set, `rollbackTo` only proceeds if the current latest
   * `publishes.contentVersion` still equals this value at the moment its
   * transaction runs — checked with `SELECT ... FOR UPDATE` so the read is
   * both fresh and locked against a concurrent insert, closing the TOCTOU
   * window a caller-side pre-read (compare-then-call) would otherwise leave
   * open between the read and the write. If it no longer matches (something
   * else published since the caller's own read), `rollbackTo` inserts
   * nothing and resolves `{ skipped: true }` instead of throwing — the
   * canary rollback route is the caller that relies on this (see its
   * docstring for why a stale rollback there would be actively harmful, not
   * just redundant).
   */
  ifLatestIs?: number;
}

/**
 * CMS-managed publish config stamped into every materialized snapshot.
 * Workstream E owns a real config table/UI for this; until then these are
 * fixed values (not invented DB state) — see plan Task D3 interfaces.
 */
const PUBLISH_CONFIG = { maxWrong: 6, minSupportedSchema: '1.0', killSwitch: false };

/**
 * M3-2: single publish pipeline — one global lock key. `publishChangeset`
 * AND `rollbackTo` (the only two writers to `publishes`) each take
 * `pg_advisory_xact_lock(PUBLISH_LOCK_KEY)` as the FIRST statement of their
 * transaction so two concurrent version-producing writes can't interleave
 * (e.g. both reading the same `nextContentVersion` before either commits —
 * publish vs publish, or the canary's rollback racing an editor's publish).
 * `pg_advisory_xact_lock` releases automatically on commit or rollback, so
 * there's nothing to unlock and no timeout to tune — one fixed key for the
 * one publish pipeline this process has, not a configurable resource.
 */
const PUBLISH_LOCK_KEY = 42;

/** `"v<contentVersion>-<sha256[0..8] of body>"` per §3.5 — the one place this format is built. */
export function etagFor(contentVersion: number, sha256: string): string {
  return `"v${contentVersion}-${sha256.slice(0, 8)}"`;
}

async function nextContentVersion(tx: Db): Promise<number> {
  const [latest] = await tx
    .select({ contentVersion: publishes.contentVersion })
    .from(publishes)
    .orderBy(desc(publishes.contentVersion))
    .limit(1);
  return (latest?.contentVersion ?? 0) + 1;
}

/**
 * Publisher-guarded publish. If `deps.applyPatches` is supplied (E6's real
 * editor publish path always passes `applyChangesetPatches`), that runs
 * FIRST, inside the same transaction, before anything else — so it reads the
 * current `categories`/`words` table state, materializes + validates it
 * (schema + budget gates; the fuller E5 `validateChangeset` gate runs BEFORE
 * this function is ever called, in the E6 action layer — see that module's
 * docstring for why status-flow/validation decisions live there, not here),
 * inserts the new immutable `publishes` row, marks `changesetId` published,
 * and writes an audit row — all inside one transaction. The `changesetId`
 * row is this publish's trigger/audit anchor. Canary/seed callers pass no
 * `applyPatches` and write `categories`/`words` directly themselves before
 * calling this, so for them the materialized state is still exactly "the
 * current table state" — this function's behavior for those callers is
 * unchanged from before `applyPatches` existed (see `PublishDeps.applyPatches`'s
 * own docstring, and this file's test suite, which never passes it).
 * `purge('/v1/content')` fires only once that transaction has committed.
 */
export async function publishChangeset(
  db: Db,
  session: Session | null,
  changesetId: number,
  deps: PublishDeps,
): Promise<{ contentVersion: number; etag: string }> {
  const actor = requireRole(session, 'publisher');

  const result = await db.transaction(async (tx) => {
    // M3-2: must stay the first statement in this transaction — see
    // PUBLISH_LOCK_KEY's docstring for why.
    await tx.execute(sql`select pg_advisory_xact_lock(${PUBLISH_LOCK_KEY})`);

    if (deps.applyPatches) {
      await deps.applyPatches(tx, changesetId);
    }

    const [categoryRows, wordRows, contentVersion] = await Promise.all([
      tx.select().from(categories),
      tx.select().from(words),
      nextContentVersion(tx),
    ]);

    const publishedAtDate = deps.now?.() ?? new Date();
    const publishedAt = publishedAtDate.toISOString();

    const { snapshot, body, sha256 } = materialize({
      categories: categoryRows,
      words: wordRows,
      config: PUBLISH_CONFIG,
      contentVersion,
      publishedAt,
    });

    const [row] = await tx
      .insert(publishes)
      .values({
        // Explicit, not the serial default: Postgres sequences are NOT
        // transactional, so an aborted insert elsewhere can permanently
        // advance `publishes_content_version_seq` without leaving a row
        // behind. Relying on the serial default here would then assign this
        // row a PK that no longer matches `contentVersion`, the value
        // `materialize()` already embedded in `snapshot`/`body`/`sha256` —
        // silently shipping a body whose embedded `contentVersion` disagrees
        // with both the row's own PK and the ETag built from it. Passing it
        // explicitly instead makes the PK's uniqueness constraint the
        // backstop: a concurrent collision aborts loudly instead of
        // diverging silently.
        contentVersion,
        changesetId,
        payload: snapshot,
        payloadBody: body,
        payloadSha: sha256,
        publishedBy: actor.email,
        publishedAt: publishedAtDate,
      })
      .returning();
    if (!row) throw new Error('publishChangeset: insert into publishes returned no row');

    await tx.update(changesets).set({ status: 'published' }).where(eq(changesets.id, changesetId));

    await tx.insert(auditLog).values({
      actor: actor.email,
      action: 'publish',
      entity: `publishes:${row.contentVersion}`,
      after: snapshot,
    });

    return { contentVersion: row.contentVersion, etag: etagFor(row.contentVersion, sha256) };
  });

  await deps.purge(CONTENT_PATH);

  return result;
}

/**
 * Publisher-guarded rollback (F-CMS-07 / §3.5: "never a pointer rewind").
 * Reads immutable `publishes` row K, re-stamps its stored snapshot with a
 * NEW `contentVersion` (`N+1`, `N` = current max) and a fresh `publishedAt`,
 * then re-serializes via `serializeSnapshot` (materialize's own serialization
 * path) so the new row's `payloadBody`/`payloadSha` are self-consistent with
 * the re-stamped snapshot — never a byte-copy of K's stored body, which would
 * embed the wrong `contentVersion`. Inserts the new row, writes an
 * `action: 'rollback'` audit row, then purges — same transactional shape as
 * `publishChangeset`.
 *
 * When `deps.ifLatestIs` is set, the very first thing the transaction does
 * is re-check (via `SELECT ... FOR UPDATE`) that it still equals the current
 * latest `contentVersion`; if not, the transaction does nothing and this
 * resolves `{ skipped: true }` — no row inserted, no purge fired. This is
 * the authoritative, race-safe version of a "latest === expected" guard: it
 * runs inside the same transaction as the insert it gates, so nothing can
 * publish in between the check and the write.
 */
export async function rollbackTo(
  db: Db,
  session: Session | null,
  version: number,
  deps: PublishDeps,
): Promise<{ contentVersion: number; etag: string } | { skipped: true }> {
  const actor = requireRole(session, 'publisher');

  const result = await db.transaction(async (tx): Promise<
    { contentVersion: number; etag: string } | { skipped: true }
  > => {
    // Same lock as publishChangeset — a rollback writes the same
    // `nextContentVersion` + `publishes` sequence, so it must serialize
    // against concurrent publishes too. See PUBLISH_LOCK_KEY's docstring.
    await tx.execute(sql`select pg_advisory_xact_lock(${PUBLISH_LOCK_KEY})`);

    if (deps.ifLatestIs !== undefined) {
      const [latestRow] = await tx
        .select({ contentVersion: publishes.contentVersion })
        .from(publishes)
        .orderBy(desc(publishes.contentVersion))
        .limit(1)
        .for('update');
      if (latestRow?.contentVersion !== deps.ifLatestIs) {
        return { skipped: true };
      }
    }

    const [target] = await tx.select().from(publishes).where(eq(publishes.contentVersion, version));
    if (!target) {
      throw new HttpError(404, `No publishes row for content version ${version}.`);
    }

    const contentVersion = await nextContentVersion(tx);
    const publishedAtDate = deps.now?.() ?? new Date();
    const publishedAt = publishedAtDate.toISOString();

    const candidate = {
      ...(target.payload as ContentSnapshot),
      contentVersion,
      publishedAt,
    };
    const snapshot = parseSnapshot(candidate);
    if (!snapshot) {
      throw new MaterializeError(
        'schema',
        `Rollback candidate re-stamped from version ${version} failed parseSnapshot validation.`,
      );
    }

    const { body, sha256 } = serializeSnapshot(snapshot);

    const [row] = await tx
      .insert(publishes)
      .values({
        // Explicit for the same reason as publishChangeset (see comment
        // there): the serial default can't be trusted to agree with the
        // `contentVersion` already embedded in `snapshot`/`body`/`sha256`.
        contentVersion,
        changesetId: null,
        payload: snapshot,
        payloadBody: body,
        payloadSha: sha256,
        publishedBy: actor.email,
        publishedAt: publishedAtDate,
      })
      .returning();
    if (!row) throw new Error('rollbackTo: insert into publishes returned no row');

    await tx.insert(auditLog).values({
      actor: actor.email,
      action: 'rollback',
      entity: `publishes:${row.contentVersion}`,
      before: target.payload,
      after: snapshot,
    });

    return { contentVersion: row.contentVersion, etag: etagFor(row.contentVersion, sha256) };
  });

  if ('skipped' in result) {
    return result;
  }

  await deps.purge(CONTENT_PATH);

  return result;
}
