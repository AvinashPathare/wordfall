import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { auditLog, categories, changesets, publishes, words } from '../drizzle/schema';
import type { Db } from '../src/server/db';
import { MaterializeError } from '../src/server/materialize';
import { publishChangeset, rollbackTo } from '../src/server/publish';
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
    const db = await createTestDb();
    const changesetId = await seedChangeset(db);

    await expect(
      db.transaction(async (tx) => {
        await tx.insert(publishes).values({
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

  it('regression: version allocation stays consistent with the materialized body even after the serial sequence is burned by an aborted insert', async () => {
    // Postgres sequences are NOT transactional: `nextval()` (the serial
    // default's source) permanently advances even inside a transaction that
    // later aborts, even though the row it would have backed never persists.
    // Burn one here — an insert that relies on the serial default, inside a
    // transaction that then throws — leaving `publishes` empty but the
    // sequence already advanced past 1.
    const db = await createTestDb();
    await seedContent(db);

    await expect(
      db.transaction(async (tx) => {
        await tx.insert(publishes).values({
          changesetId: null,
          payload: { schemaVersion: '1.1' },
          payloadBody: '{"schemaVersion":"1.1"}',
          payloadSha: 'deadbeef',
          publishedBy: 'burn@example.com',
        });
        throw new Error('burn the sequence, then abort');
      }),
    ).rejects.toThrow('burn the sequence, then abort');

    expect(await db.select().from(publishes)).toHaveLength(0);

    // The table is empty, so the correct next version is 1 — but if the
    // insert below relied on the (now-burned-past-1) serial default instead
    // of the explicitly computed `contentVersion`, the row's actual PK would
    // be 2 while `materialize()` had already embedded `contentVersion: 1`
    // into the sha'd `payload`/`payloadBody`.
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
});
