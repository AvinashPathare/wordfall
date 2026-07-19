import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import type { Transaction } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { describe, expect, it } from 'vitest';
import { applyChangesetPatches } from '../src/server/apply-patches';
import { openDraftFor, upsertPatches } from '../src/server/changesets';
import type { PatchEntry } from '../src/server/changesets';
import { auditLog, categories, changesets, publishes, words } from '../drizzle/schema';
import { createDb } from '../src/server/db';
import type { Db } from '../src/server/db';
import { MaterializeError } from '../src/server/materialize';
import { publishChangeset, rollbackTo } from '../src/server/publish';
import type { PublishDeps } from '../src/server/publish';
import type { Session } from '../src/server/session';
import { createTestDb } from './helpers/pglite';

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    userId: 'user-1',
    email: 'publisher@example.com',
    role: 'publisher',
    sso: true,
    ...overrides,
  };
}

/** Seeds one enabled category + one enabled word — a minimal schema-valid table state. */
async function seedContent(db: Db): Promise<void> {
  await db.insert(categories).values({
    id: 'animals',
    name: 'Animals',
    slug: 'animals',
    emoji: '🐶',
    color: '#20132B',
    sortOrder: 0,
    enabled: true,
    locale: 'en',
  });
  await db.insert(words).values({
    id: 'dog',
    categoryId: 'animals',
    text: 'DOG',
    hint: 'A loyal pet',
    difficulty: 'easy',
    enabled: true,
  });
}

async function seedChangeset(db: Db, author = 'editor@example.com'): Promise<number> {
  const [row] = await db.insert(changesets).values({ author }).returning();
  if (!row) throw new Error('seedChangeset: insert returned no row');
  return row.id;
}

function makePurge(): { purge: (path: string) => Promise<void>; purged: string[] } {
  const purged: string[] = [];
  return {
    purge: async (path: string) => {
      purged.push(path);
    },
    purged,
  };
}

/**
 * A fresh migrated PGlite-backed `Db` that also records, in order, every SQL
 * statement executed INSIDE any `db.transaction(...)` call made against it
 * (statements outside a transaction are not recorded — nothing here needs
 * them). Used only by the M3-2 advisory-lock test below.
 *
 * Why this indirection instead of spying on `db`/`tx` directly: drizzle's
 * PGlite session hands `PglitePreparedQuery` a *different* client-like
 * object per transaction — the one PGlite's own `client.transaction()`
 * constructs internally — not the top-level `client` passed to `createDb`.
 * Monkeypatching the top-level `client.query`/`client.exec` therefore never
 * sees statements issued from inside a `db.transaction()` callback (proven
 * with a throwaway probe while writing this test). Wrapping
 * `client.transaction` itself, and patching `.query`/`.exec` on the
 * transaction-scoped object it hands back before drizzle ever touches it,
 * is the one point that observes every statement drizzle actually sends.
 */
async function createSpyDb(): Promise<{ db: Db; calls: string[] }> {
  const client = new PGlite();
  const calls: string[] = [];
  const originalTransaction = client.transaction.bind(client);
  client.transaction = (async <T>(callback: (tx: Transaction) => Promise<T>) => {
    return originalTransaction(async (tx: Transaction) => {
      const originalQuery = tx.query.bind(tx);
      tx.query = (async (query: string, params?: unknown[], options?: unknown) => {
        calls.push(query);
        return originalQuery(query, params as never, options as never);
      }) as Transaction['query'];
      const originalExec = tx.exec.bind(tx);
      tx.exec = (async (query: string, options?: unknown) => {
        calls.push(query);
        return originalExec(query, options as never);
      }) as Transaction['exec'];
      return callback(tx);
    });
  }) as typeof client.transaction;

  const db = createDb(client);
  await migrate(db, { migrationsFolder: new URL('../drizzle/migrations', import.meta.url).pathname });
  // The migrator itself runs each migration inside a transaction, which the
  // spy above dutifully records — clear that noise so `calls` reflects only
  // what the test under study (publishChangeset) actually executes.
  calls.length = 0;
  return { db, calls };
}

describe('publishChangeset', () => {
  it('publisher publishes: publishes row inserted with version 1, sha matches body, purge called once with /v1/content', async () => {
    const db = await createTestDb();
    await seedContent(db);
    const changesetId = await seedChangeset(db);
    const { purge, purged } = makePurge();

    const result = await publishChangeset(db, makeSession(), changesetId, {
      purge,
      now: () => new Date('2026-07-18T10:00:00.000Z'),
    });

    expect(result.contentVersion).toBe(1);

    const rows = await db.select().from(publishes);
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.contentVersion).toBe(1);
    expect(row.changesetId).toBe(changesetId);
    expect(row.publishedBy).toBe('publisher@example.com');

    const expectedSha = createHash('sha256').update(row.payloadBody).digest('hex');
    expect(row.payloadSha).toBe(expectedSha);
    expect(result.etag).toBe(`"v1-${expectedSha.slice(0, 8)}"`);

    expect(purged).toEqual(['/v1/content']);

    const [changeset] = await db.select().from(changesets).where(eq(changesets.id, changesetId));
    expect(changeset?.status).toBe('published');
  });

  it('editor publish attempt → HttpError 403, nothing inserted, no purge', async () => {
    const db = await createTestDb();
    await seedContent(db);
    const changesetId = await seedChangeset(db);
    const { purge, purged } = makePurge();

    await expect(
      publishChangeset(db, makeSession({ role: 'editor' }), changesetId, { purge }),
    ).rejects.toThrowError(expect.objectContaining({ status: 403 }));

    expect(await db.select().from(publishes)).toHaveLength(0);
    expect(purged).toEqual([]);
  });

  it('null / non-sso session → 401', async () => {
    const db = await createTestDb();
    await seedContent(db);
    const changesetId = await seedChangeset(db);
    const { purge, purged } = makePurge();

    await expect(publishChangeset(db, null, changesetId, { purge })).rejects.toThrowError(
      expect.objectContaining({ status: 401 }),
    );
    await expect(
      publishChangeset(db, makeSession({ sso: false }), changesetId, { purge }),
    ).rejects.toThrowError(expect.objectContaining({ status: 401 }));

    expect(await db.select().from(publishes)).toHaveLength(0);
    expect(purged).toEqual([]);
  });

  it('schema-invalid table state → MaterializeError, transaction rolled back, no publishes row, no purge', async () => {
    const db = await createTestDb();
    // Hand-tampered row bypassing app-layer validation: trailing whitespace
    // fails the normalized-whitespace refinement (same technique as D2's
    // materialize.test.ts schema-error case).
    await db.insert(categories).values({
      id: 'animals',
      name: 'Animals',
      slug: 'animals',
      emoji: '🐶',
      color: '#20132B',
      sortOrder: 0,
      enabled: true,
      locale: 'en',
    });
    await db.insert(words).values({
      id: 'dog',
      categoryId: 'animals',
      text: 'DOG ',
      hint: 'A loyal pet',
      difficulty: 'easy',
      enabled: true,
    });
    const changesetId = await seedChangeset(db);
    const { purge, purged } = makePurge();

    await expect(publishChangeset(db, makeSession(), changesetId, { purge })).rejects.toThrow(MaterializeError);

    expect(await db.select().from(publishes)).toHaveLength(0);
    expect(purged).toEqual([]);
    const [changeset] = await db.select().from(changesets).where(eq(changesets.id, changesetId));
    expect(changeset?.status).toBe('draft');
    expect(await db.select().from(auditLog)).toHaveLength(0);
  });

  it('proves genuine multi-statement rollback: a write that succeeds earlier in a transaction is undone when a later statement in the SAME transaction throws', async () => {
    // The schema-invalid test above throws before any write is attempted, so
    // it can't by itself prove `db.transaction` rolls back prior writes, not
    // just short-circuit before writing. This test forces the failure AFTER
    // a successful insert, in the same transaction, to verify PGlite +
    // drizzle actually undo it — the mechanism publishChangeset/rollbackTo
    // depend on for atomicity.
    // `contentVersion` has no default (E0 dropped the `serial` PK — see
    // test/db.test.ts), so this raw insert must supply one explicitly or it
    // would fail on a NOT NULL violation before ever reaching the forced
    // throw below, which would prove nothing about rollback.
    const db = await createTestDb();
    const changesetId = await seedChangeset(db);

    await expect(
      db.transaction(async (tx) => {
        await tx.insert(publishes).values({
          contentVersion: 1,
          changesetId,
          payload: { schemaVersion: '1.1' },
          payloadBody: '{"schemaVersion":"1.1"}',
          payloadSha: 'deadbeef',
          publishedBy: 'publisher@example.com',
        });
        throw new Error('forced failure after a successful write');
      }),
    ).rejects.toThrow('forced failure after a successful write');

    expect(await db.select().from(publishes)).toHaveLength(0);
  });

  it('regression: version allocation stays consistent with the materialized body even after an aborted insert that itself supplied an explicit contentVersion', async () => {
    // Before E0, this test burned a `serial` sequence: Postgres sequences
    // are NOT transactional, so `nextval()` (the serial default's source)
    // permanently advanced even inside a transaction that later aborted,
    // even though the row it would have backed never persisted — a real
    // hazard if some OTHER code path ever relied on that default instead of
    // computing `contentVersion` explicitly. E0 removed the hazard at the
    // root: `publishes.contentVersion` has no default at all now (see
    // drizzle/schema.ts and test/db.test.ts), so there is no sequence left
    // to burn — every insert, including this one, must name its own
    // `contentVersion`. What's still worth guarding is the adjacent
    // invariant: an aborted transaction's rolled-back insert (even one that
    // supplied an explicit, now-abandoned `contentVersion`) must leave
    // `nextContentVersion`'s `SELECT max(contentVersion)+1` computation
    // untouched for the next real publish.
    const db = await createTestDb();
    await seedContent(db);

    await expect(
      db.transaction(async (tx) => {
        await tx.insert(publishes).values({
          contentVersion: 999,
          changesetId: null,
          payload: { schemaVersion: '1.1' },
          payloadBody: '{"schemaVersion":"1.1"}',
          payloadSha: 'deadbeef',
          publishedBy: 'burn@example.com',
        });
        throw new Error('abort after a successful explicit-version insert');
      }),
    ).rejects.toThrow('abort after a successful explicit-version insert');

    expect(await db.select().from(publishes)).toHaveLength(0);

    // The table is empty, so the correct next version is 1 — proves the
    // rolled-back row (contentVersion 999) doesn't leak into
    // nextContentVersion()'s max(), and the row's actual PK, the
    // contentVersion embedded in the materialized body, and the ETag all
    // still agree.
    const changesetId = await seedChangeset(db);
    const { purge } = makePurge();
    const result = await publishChangeset(db, makeSession(), changesetId, {
      purge,
      now: () => new Date('2026-07-18T10:00:00.000Z'),
    });

    const [row] = await db.select().from(publishes).where(eq(publishes.contentVersion, result.contentVersion));
    expect(row).toBeDefined();

    const embeddedVersion = (JSON.parse(row!.payloadBody) as { contentVersion: number }).contentVersion;
    expect(row!.contentVersion).toBe(embeddedVersion);
    expect((row!.payload as { contentVersion: number }).contentVersion).toBe(row!.contentVersion);
    expect(result.etag).toBe(`"v${embeddedVersion}-${row!.payloadSha.slice(0, 8)}"`);

    // Pins down the correct value, not just internal self-consistency —
    // without this, a bug that shifted every number by the same amount
    // would still pass the equality checks above.
    expect(row!.contentVersion).toBe(1);
  });

  it('second publish increments contentVersion to 2', async () => {
    const db = await createTestDb();
    await seedContent(db);
    const { purge } = makePurge();

    const changeset1 = await seedChangeset(db);
    const first = await publishChangeset(db, makeSession(), changeset1, {
      purge,
      now: () => new Date('2026-07-18T10:00:00.000Z'),
    });
    expect(first.contentVersion).toBe(1);

    const changeset2 = await seedChangeset(db);
    const second = await publishChangeset(db, makeSession(), changeset2, {
      purge,
      now: () => new Date('2026-07-18T11:00:00.000Z'),
    });
    expect(second.contentVersion).toBe(2);

    expect(await db.select().from(publishes)).toHaveLength(2);
  });

  it('every publish and rollback writes an audit_log row with actor and action', async () => {
    const db = await createTestDb();
    await seedContent(db);
    const { purge } = makePurge();

    const changesetId = await seedChangeset(db);
    await publishChangeset(db, makeSession(), changesetId, {
      purge,
      now: () => new Date('2026-07-18T10:00:00.000Z'),
    });

    const afterPublish = await db.select().from(auditLog);
    expect(afterPublish).toHaveLength(1);
    expect(afterPublish[0]).toMatchObject({ actor: 'publisher@example.com', action: 'publish' });

    await rollbackTo(db, makeSession(), 1, { purge, now: () => new Date('2026-07-18T12:00:00.000Z') });

    const afterRollback = await db.select().from(auditLog);
    expect(afterRollback).toHaveLength(2);
    expect(afterRollback[1]).toMatchObject({ actor: 'publisher@example.com', action: 'rollback' });
  });
});

describe('rollbackTo', () => {
  it('rollbackTo(1) after v2: new row v3, payload content equals v1 except contentVersion=3 and publishedAt fresh, audit action rollback', async () => {
    const db = await createTestDb();
    await seedContent(db);
    const { purge } = makePurge();

    const changeset1 = await seedChangeset(db);
    await publishChangeset(db, makeSession(), changeset1, {
      purge,
      now: () => new Date('2026-07-18T10:00:00.000Z'),
    });

    // Mutate table state so v2's content genuinely differs from v1's.
    await db.update(words).set({ hint: 'Updated hint' }).where(eq(words.id, 'dog'));
    const changeset2 = await seedChangeset(db);
    await publishChangeset(db, makeSession(), changeset2, {
      purge,
      now: () => new Date('2026-07-18T11:00:00.000Z'),
    });

    const [v1Row] = await db.select().from(publishes).where(eq(publishes.contentVersion, 1));
    expect(v1Row).toBeDefined();

    const rollbackResult = await rollbackTo(db, makeSession(), 1, {
      purge,
      now: () => new Date('2026-07-18T12:00:00.000Z'),
    });
    if ('skipped' in rollbackResult) throw new Error('expected a real rollback result, not a skip');

    expect(rollbackResult.contentVersion).toBe(3);

    const rows = await db.select().from(publishes);
    expect(rows).toHaveLength(3);
    const v3Row = rows.find((r) => r.contentVersion === 3);
    expect(v3Row).toBeDefined();

    const v1Payload = v1Row!.payload as Record<string, unknown>;
    const v3Payload = v3Row!.payload as Record<string, unknown>;

    expect(v3Payload).toEqual({
      ...v1Payload,
      contentVersion: 3,
      publishedAt: '2026-07-18T12:00:00.000Z',
    });
    expect(v3Payload.contentVersion).toBe(3);
    expect(v3Payload.publishedAt).toBe('2026-07-18T12:00:00.000Z');
    expect(v3Payload.publishedAt).not.toBe(v1Payload.publishedAt);

    // body/sha must be self-consistent with the re-stamped payload, not a
    // byte-copy of v1's stored body.
    expect(v3Row!.payloadBody).not.toBe(v1Row!.payloadBody);
    const expectedSha = createHash('sha256').update(v3Row!.payloadBody).digest('hex');
    expect(v3Row!.payloadSha).toBe(expectedSha);
    expect(JSON.parse(v3Row!.payloadBody)).toEqual(v3Payload);

    // Same version-allocation invariant as the regression test above: the
    // row's actual PK must equal the contentVersion materialize() embedded
    // in the body/snapshot, and the returned ETag must reflect that same
    // version — never a serial-default value that drifted from it.
    const embeddedVersion = (JSON.parse(v3Row!.payloadBody) as { contentVersion: number }).contentVersion;
    expect(v3Row!.contentVersion).toBe(embeddedVersion);
    expect(rollbackResult.contentVersion).toBe(embeddedVersion);
    expect(rollbackResult.etag).toBe(`"v${embeddedVersion}-${v3Row!.payloadSha.slice(0, 8)}"`);

    const auditRows = await db.select().from(auditLog).where(eq(auditLog.action, 'rollback'));
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]).toMatchObject({ actor: 'publisher@example.com', action: 'rollback' });
  });

  it('rejects a non-publisher / unauthenticated rollback and leaves no new row', async () => {
    const db = await createTestDb();
    await seedContent(db);
    const { purge } = makePurge();
    const changesetId = await seedChangeset(db);
    await publishChangeset(db, makeSession(), changesetId, {
      purge,
      now: () => new Date('2026-07-18T10:00:00.000Z'),
    });

    await expect(
      rollbackTo(db, makeSession({ role: 'editor' }), 1, { purge }),
    ).rejects.toThrowError(expect.objectContaining({ status: 403 }));
    await expect(rollbackTo(db, null, 1, { purge })).rejects.toThrowError(
      expect.objectContaining({ status: 401 }),
    );

    expect(await db.select().from(publishes)).toHaveLength(1);
  });

  it('rollbackTo an unknown version → HttpError 404, no new row inserted, no purge', async () => {
    const db = await createTestDb();
    await seedContent(db);
    const { purge, purged } = makePurge();
    const changesetId = await seedChangeset(db);
    await publishChangeset(db, makeSession(), changesetId, {
      purge,
      now: () => new Date('2026-07-18T10:00:00.000Z'),
    });
    purged.length = 0;

    await expect(rollbackTo(db, makeSession(), 999, { purge })).rejects.toThrowError(
      expect.objectContaining({ status: 404 }),
    );

    expect(await db.select().from(publishes)).toHaveLength(1);
    expect(purged).toEqual([]);
  });

  it('deps.ifLatestIs stale (a publish landed after it was captured) → { skipped: true }, no new row, no purge, checked from INSIDE the transaction', async () => {
    // Simulates the canary route's TOCTOU window without needing real
    // concurrency: capture "latest = v1" the way a caller would, then let a
    // second publish land (v2) BEFORE calling rollbackTo with the
    // now-stale ifLatestIs: 1. The guard must be evaluated fresh inside
    // rollbackTo's own transaction — not trust the caller's stale capture —
    // so it must skip even though the caller still believes v1 is latest.
    const db = await createTestDb();
    await seedContent(db);
    const { purge, purged } = makePurge();

    const changeset1 = await seedChangeset(db);
    const first = await publishChangeset(db, makeSession(), changeset1, {
      purge,
      now: () => new Date('2026-07-18T10:00:00.000Z'),
    });
    expect(first.contentVersion).toBe(1);
    const capturedLatest = first.contentVersion; // caller's now-stale belief

    const changeset2 = await seedChangeset(db);
    const second = await publishChangeset(db, makeSession(), changeset2, {
      purge,
      now: () => new Date('2026-07-18T11:00:00.000Z'),
    });
    expect(second.contentVersion).toBe(2);
    purged.length = 0;

    const result = await rollbackTo(db, makeSession(), capturedLatest, {
      purge,
      ifLatestIs: capturedLatest,
    });

    expect(result).toEqual({ skipped: true });
    expect(await db.select().from(publishes)).toHaveLength(2);
    expect(purged).toEqual([]);
  });

  it('deps.ifLatestIs matches the true latest → rollback proceeds normally, new row inserted, purge fires', async () => {
    const db = await createTestDb();
    await seedContent(db);
    const { purge, purged } = makePurge();

    const changeset1 = await seedChangeset(db);
    const first = await publishChangeset(db, makeSession(), changeset1, {
      purge,
      now: () => new Date('2026-07-18T10:00:00.000Z'),
    });

    const changeset2 = await seedChangeset(db);
    const second = await publishChangeset(db, makeSession(), changeset2, {
      purge,
      now: () => new Date('2026-07-18T11:00:00.000Z'),
    });
    purged.length = 0;

    const result = await rollbackTo(db, makeSession(), first.contentVersion, {
      purge,
      ifLatestIs: second.contentVersion,
    });

    expect(result).not.toEqual({ skipped: true });
    if ('skipped' in result) throw new Error('expected a real rollback result');
    expect(result.contentVersion).toBe(3);
    expect(await db.select().from(publishes)).toHaveLength(3);
    expect(purged).toEqual(['/v1/content']);
  });
});

describe('PublishDeps.applyPatches (E6 integration)', () => {
  /** A draft changeset whose patches create a category and a word — with NO pre-existing live rows, so the published content can only have come from applying these patches. */
  async function seedChangesetWithPatches(db: Db, author = 'editor@example.com'): Promise<number> {
    const session: Session = { userId: 'user-1', email: author, role: 'editor', sso: true };
    const changesetId = await openDraftFor(db, session);
    const entries: PatchEntry[] = [
      {
        entity: 'category',
        entityId: 'animals',
        patch: {
          id: 'animals',
          name: 'Animals',
          slug: 'animals',
          emoji: '🐶',
          color: '#20132B',
          sortOrder: 0,
          enabled: true,
          locale: 'en',
        },
      },
      {
        entity: 'word',
        entityId: 'dog',
        patch: {
          id: 'dog',
          categoryId: 'animals',
          text: 'DOG',
          hint: 'Patched hint, not any pre-patch table state',
          difficulty: 'easy',
          enabled: true,
        },
      },
    ];
    await upsertPatches(db, changesetId, entries);
    return changesetId;
  }

  it("applies the changeset's patches before materialize: both the live tables and the published snapshot reflect the patch content", async () => {
    const db = await createTestDb();
    const changesetId = await seedChangesetWithPatches(db);
    const { purge, purged } = makePurge();

    const result = await publishChangeset(db, makeSession(), changesetId, {
      purge,
      applyPatches: applyChangesetPatches,
      now: () => new Date('2026-07-18T10:00:00.000Z'),
    });

    expect(result.contentVersion).toBe(1);
    expect(purged).toEqual(['/v1/content']);

    // The live tables were actually written — applyChangesetPatches ran for real.
    const categoryRows = await db.select().from(categories);
    expect(categoryRows).toHaveLength(1);
    expect(categoryRows[0]).toMatchObject({ id: 'animals', name: 'Animals' });
    const wordRows = await db.select().from(words);
    expect(wordRows).toHaveLength(1);
    expect(wordRows[0]).toMatchObject({ id: 'dog', hint: 'Patched hint, not any pre-patch table state' });

    // The published payload embeds that same patched content.
    const [row] = await db.select().from(publishes).where(eq(publishes.contentVersion, result.contentVersion));
    const payload = row!.payload as { words: Array<{ id: string; hint: string }> };
    expect(payload.words).toEqual([
      expect.objectContaining({ id: 'dog', hint: 'Patched hint, not any pre-patch table state' }),
    ]);

    const [changeset] = await db.select().from(changesets).where(eq(changesets.id, changesetId));
    expect(changeset?.status).toBe('published');
  });

  it('proves ONE transaction: a forced failure AFTER applyPatches has really written categories/words rolls back BOTH those writes and everything that would follow (publishes row, changeset status, audit row) — nothing persists, no purge fires', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangesetWithPatches(db);
    const { purge, purged } = makePurge();

    const throwingApplyPatches: NonNullable<PublishDeps['applyPatches']> = async (tx, id) => {
      // The REAL patch application — not a stub — so a survivor here would
      // prove this ISN'T one transaction, not just that the publishes insert
      // never ran.
      await applyChangesetPatches(tx, id);
      throw new Error('forced failure after real patch application');
    };

    await expect(
      publishChangeset(db, makeSession(), changesetId, { purge, applyPatches: throwingApplyPatches }),
    ).rejects.toThrow('forced failure after real patch application');

    // Nothing from applyChangesetPatches survived the rollback...
    expect(await db.select().from(categories)).toHaveLength(0);
    expect(await db.select().from(words)).toHaveLength(0);
    // ...nor did anything downstream of it in the same transaction.
    expect(await db.select().from(publishes)).toHaveLength(0);
    expect(await db.select().from(auditLog)).toHaveLength(0);
    expect(purged).toEqual([]);
    const [changeset] = await db.select().from(changesets).where(eq(changesets.id, changesetId));
    expect(changeset?.status).toBe('draft');
  });
});

describe('publishChangeset — advisory lock (M3-2)', () => {
  // PGlite is a single-process, single-connection embedded Postgres: every
  // `db.transaction()` call against one PGlite instance is queued and run to
  // completion serially by the client itself, with no way to open two
  // genuinely concurrent sessions. A throwaway probe proved this directly:
  // firing two overlapping `db.transaction()` calls (no lock involved at
  // all) against one PGlite client, the second transaction's first
  // statement never started until the first transaction's LAST statement
  // had finished — recorded event order was exactly
  // ['A:start','A:after-sleep','B:start','B:after-select'], i.e. fully
  // serial, proving nothing about locking since nothing here is concurrent
  // to begin with. So a behavioral "does the second publish block on the
  // first" test is unobservable on this test DB, and the task brief's
  // fallback applies: assert the lock statement's position in the
  // transaction's statement order instead.
  it('SELECT pg_advisory_xact_lock(42) is the first statement executed inside the publish transaction', async () => {
    const { db, calls } = await createSpyDb();
    await seedContent(db);
    const changesetId = await seedChangeset(db);
    const { purge } = makePurge();

    await publishChangeset(db, makeSession(), changesetId, {
      purge,
      now: () => new Date('2026-07-18T10:00:00.000Z'),
    });

    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0]?.toLowerCase()).toContain('pg_advisory_xact_lock');
  });

  it('SELECT pg_advisory_xact_lock(42) is also the first statement inside the rollbackTo transaction — a rollback writes the same nextContentVersion + publishes sequence and must serialize against concurrent publishes', async () => {
    const { db, calls } = await createSpyDb();
    await seedContent(db);
    const changesetId = await seedChangeset(db);
    const { purge } = makePurge();
    await publishChangeset(db, makeSession(), changesetId, {
      purge,
      now: () => new Date('2026-07-18T10:00:00.000Z'),
    });

    calls.length = 0;
    await rollbackTo(db, makeSession(), 1, { purge, now: () => new Date('2026-07-18T12:00:00.000Z') });

    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0]?.toLowerCase()).toContain('pg_advisory_xact_lock');
  });

  it('the lock statement executes without error on a real PGlite connection (proves the call is valid SQL, not just well-ordered)', async () => {
    const db = await createTestDb();
    await expect(
      db.transaction(async (tx) => {
        await tx.execute('select pg_advisory_xact_lock(42)');
      }),
    ).resolves.not.toThrow();
  });

  it('a publish that fails after taking the lock still leaves the lock statement as the first call — the lock is inside the same transaction as the rest of the work, not a separate pre-step', async () => {
    // Regression against a wrong implementation that took the lock via a
    // side connection / outside `db.transaction`, which would make it
    // invisible to a rollback and could leave it held past the failed
    // publish. Reuses the schema-invalid-table-state failure case from the
    // suite above to force the transaction to abort AFTER the lock
    // statement has already run.
    const { db, calls } = await createSpyDb();
    await db.insert(categories).values({
      id: 'animals',
      name: 'Animals',
      slug: 'animals',
      emoji: '🐶',
      color: '#20132B',
      sortOrder: 0,
      enabled: true,
      locale: 'en',
    });
    await db.insert(words).values({
      id: 'dog',
      categoryId: 'animals',
      text: 'DOG ', // trailing whitespace fails the schema refinement
      hint: 'A loyal pet',
      difficulty: 'easy',
      enabled: true,
    });
    const changesetId = await seedChangeset(db);
    const { purge } = makePurge();

    await expect(publishChangeset(db, makeSession(), changesetId, { purge })).rejects.toThrow(MaterializeError);

    expect(calls[0]?.toLowerCase()).toContain('pg_advisory_xact_lock');
    expect(await db.select().from(publishes)).toHaveLength(0);
  });
});
