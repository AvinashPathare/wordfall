import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { publish, returnToDraft, submitForReview } from '../src/server/actions/review';
import { openDraftFor, upsertPatches } from '../src/server/changesets';
import type { PatchEntry } from '../src/server/changesets';
import { auditLog, categories, changesets, publishes, words } from '../drizzle/schema';
import type { Db } from '../src/server/db';
import type { Session } from '../src/server/session';
import { createTestDb } from './helpers/pglite';

/**
 * E6: `submitForReview`/`returnToDraft`/`publish` — the status-flow gate
 * (`src/server/actions/review.ts`). `publish`'s "clean changeset publishes
 * atomically" case is asserted here at the ACTION layer (proving the real
 * wiring: `applyChangesetPatches` actually lands, `publishChangeset` is
 * really called, the changeset really flips to `published`); the deeper
 * "this is ONE transaction" proof (an injected throw after real patch
 * application rolling back everything) lives in `test/publish.test.ts`'s
 * "PublishDeps.applyPatches" suite, since that's the layer that owns the
 * transaction boundary `publish` here just delegates to.
 */

function makeSession(overrides: Partial<Session> = {}): Session {
  return { userId: 'user-1', email: 'author@example.com', role: 'editor', sso: true, ...overrides };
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

const VALID_COLOR = '#A78BFA';

function categoryPatch(id: string, overrides: Partial<Record<string, unknown>> = {}): PatchEntry {
  return {
    entity: 'category',
    entityId: id,
    patch: {
      id,
      name: id,
      slug: id,
      emoji: '🔹',
      color: VALID_COLOR,
      sortOrder: 0,
      enabled: true,
      locale: 'en',
      ...overrides,
    },
  };
}

const NATO = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliett'];

/** Clean, schema-valid, non-duplicate/profane word patches — enough to clear pack-tiny/pack-small. */
function cleanWordPatches(categoryId: string, count: number): PatchEntry[] {
  return NATO.slice(0, count).map((name) => ({
    entity: 'word' as const,
    entityId: `${categoryId}-${name.toLowerCase()}`,
    patch: { id: `${categoryId}-${name.toLowerCase()}`, categoryId, text: name, hint: `Hint for ${name}`, difficulty: 'easy', enabled: true },
  }));
}

/** A draft changeset, in `status`, with `patchCount` clean word patches under one clean category (10 words clears pack-small/pack-tiny — no findings unless the caller adds more patches). */
async function seedChangeset(
  db: Db,
  status: 'draft' | 'in_review' | 'published',
  author = 'author@example.com',
): Promise<number> {
  const session = makeSession({ email: author });
  const changesetId = await openDraftFor(db, session);
  await upsertPatches(db, changesetId, [categoryPatch('animals'), ...cleanWordPatches('animals', 10)]);
  if (status !== 'draft') {
    await db.update(changesets).set({ status }).where(eq(changesets.id, changesetId));
  }
  return changesetId;
}

describe('submitForReview', () => {
  it('rejects a null session with 401', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangeset(db, 'draft');

    await expect(submitForReview(db, null, changesetId)).rejects.toThrowError(
      expect.objectContaining({ status: 401 }),
    );
  });

  it('rejects a session that is not the changeset author with 403', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangeset(db, 'draft', 'author@example.com');

    await expect(
      submitForReview(db, makeSession({ email: 'someone-else@example.com' }), changesetId),
    ).rejects.toThrowError(expect.objectContaining({ status: 403 }));

    const [row] = await db.select().from(changesets).where(eq(changesets.id, changesetId));
    expect(row?.status).toBe('draft');
  });

  it('404s for an unknown changeset id', async () => {
    const db = await createTestDb();
    await expect(submitForReview(db, makeSession(), 999)).rejects.toThrowError(
      expect.objectContaining({ status: 404 }),
    );
  });

  it('409s when the changeset is not currently a draft', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangeset(db, 'in_review');

    await expect(submitForReview(db, makeSession(), changesetId)).rejects.toThrowError(
      expect.objectContaining({ status: 409 }),
    );
  });

  it('the author transitions their own draft to in_review', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangeset(db, 'draft');

    await submitForReview(db, makeSession(), changesetId);

    const [row] = await db.select().from(changesets).where(eq(changesets.id, changesetId));
    expect(row?.status).toBe('in_review');
  });
});

describe('returnToDraft', () => {
  it('rejects a null session with 401', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangeset(db, 'in_review');

    await expect(returnToDraft(db, null, changesetId)).rejects.toThrowError(
      expect.objectContaining({ status: 401 }),
    );
  });

  it('rejects a non-author, non-publisher session with 403', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangeset(db, 'in_review');

    await expect(
      returnToDraft(db, makeSession({ email: 'someone-else@example.com', role: 'editor' }), changesetId),
    ).rejects.toThrowError(expect.objectContaining({ status: 403 }));
  });

  it('the author can return their own in_review changeset to draft', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangeset(db, 'in_review');

    await returnToDraft(db, makeSession({ email: 'author@example.com' }), changesetId);

    const [row] = await db.select().from(changesets).where(eq(changesets.id, changesetId));
    expect(row?.status).toBe('draft');
  });

  it('a publisher (not the author) can also return it to draft', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangeset(db, 'in_review');

    await returnToDraft(db, makeSession({ email: 'publisher@example.com', role: 'publisher' }), changesetId);

    const [row] = await db.select().from(changesets).where(eq(changesets.id, changesetId));
    expect(row?.status).toBe('draft');
  });

  it('409s when the changeset is not currently in review', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangeset(db, 'draft');

    await expect(
      returnToDraft(db, makeSession({ email: 'publisher@example.com', role: 'publisher' }), changesetId),
    ).rejects.toThrowError(expect.objectContaining({ status: 409 }));
  });
});

describe('publish', () => {
  function publisherSession(overrides: Partial<Session> = {}): Session {
    return { userId: 'user-2', email: 'publisher@example.com', role: 'publisher', sso: true, ...overrides };
  }

  it('rejects a null session with 401 and an editor session with 403 — nothing published', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangeset(db, 'in_review');
    const { purge, purged } = makePurge();

    await expect(publish(db, null, changesetId, { purge })).rejects.toThrowError(
      expect.objectContaining({ status: 401 }),
    );
    await expect(publish(db, makeSession({ role: 'editor' }), changesetId, { purge })).rejects.toThrowError(
      expect.objectContaining({ status: 403 }),
    );

    expect(await db.select().from(publishes)).toHaveLength(0);
    expect(purged).toEqual([]);
  });

  it('409s when the changeset is a draft (never submitted) — nothing published', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangeset(db, 'draft');
    const { purge, purged } = makePurge();

    await expect(publish(db, publisherSession(), changesetId, { purge })).rejects.toThrowError(
      expect.objectContaining({ status: 409 }),
    );

    expect(await db.select().from(publishes)).toHaveLength(0);
    expect(purged).toEqual([]);
  });

  it('404s for an unknown changeset id', async () => {
    const db = await createTestDb();
    const { purge } = makePurge();

    await expect(publish(db, publisherSession(), 999, { purge })).rejects.toThrowError(
      expect.objectContaining({ status: 404 }),
    );
  });

  it('in_review with a blocking finding: returns { blocked: true, findings } and publishes NOTHING — zero rows, zero purge, zero table writes, status unchanged', async () => {
    const db = await createTestDb();
    const session = makeSession();
    const changesetId = await openDraftFor(db, session);
    // A pack-tiny blocker: only 3 enabled words.
    await upsertPatches(db, changesetId, [categoryPatch('tiny'), ...cleanWordPatches('tiny', 3)]);
    await db.update(changesets).set({ status: 'in_review' }).where(eq(changesets.id, changesetId));
    const { purge, purged } = makePurge();

    const result = await publish(db, publisherSession(), changesetId, { purge });

    expect(result.blocked).toBe(true);
    if (!result.blocked) throw new Error('expected a blocked result');
    expect(result.findings.some((f) => f.rule === 'pack-tiny' && f.severity === 'block')).toBe(true);

    expect(await db.select().from(publishes)).toHaveLength(0);
    expect(await db.select().from(categories)).toHaveLength(0);
    expect(await db.select().from(words)).toHaveLength(0);
    expect(await db.select().from(auditLog)).toHaveLength(0);
    expect(purged).toEqual([]);

    const [row] = await db.select().from(changesets).where(eq(changesets.id, changesetId));
    expect(row?.status).toBe('in_review');
  });

  it('a clean in_review changeset publishes atomically: tables updated via applyChangesetPatches, a publishes row inserted, the changeset marked published, an audit row written, purge fired — and warnings (non-blocking findings) are surfaced', async () => {
    const db = await createTestDb();
    const session = makeSession();
    const changesetId = await openDraftFor(db, session);
    // 10 clean words plus one with an empty hint (warn, not block).
    await upsertPatches(db, changesetId, [
      categoryPatch('animals'),
      ...cleanWordPatches('animals', 10),
      { entity: 'word', entityId: 'animals-nohint', patch: { id: 'animals-nohint', categoryId: 'animals', text: 'Kilo', hint: '', difficulty: 'easy', enabled: true } },
    ]);
    await db.update(changesets).set({ status: 'in_review' }).where(eq(changesets.id, changesetId));
    const { purge, purged } = makePurge();

    const result = await publish(db, publisherSession(), changesetId, { purge, now: () => new Date('2026-07-18T10:00:00.000Z') });

    expect(result.blocked).toBe(false);
    if (result.blocked) throw new Error('expected a successful publish');
    expect(result.contentVersion).toBe(1);
    expect(result.etag).toMatch(/^"v1-[0-9a-f]{8}"$/);
    expect(result.warnings).toEqual([
      expect.objectContaining({ entityId: 'animals-nohint', rule: 'empty-hint', severity: 'warn' }),
    ]);

    // Tables reflect the patches (applyChangesetPatches really ran).
    const categoryRows = await db.select().from(categories);
    expect(categoryRows).toHaveLength(1);
    expect(categoryRows[0]).toMatchObject({ id: 'animals' });
    const wordRows = await db.select().from(words);
    expect(wordRows).toHaveLength(11);

    // Publish row + changeset status + audit row + purge.
    expect(await db.select().from(publishes)).toHaveLength(1);
    const [changeset] = await db.select().from(changesets).where(eq(changesets.id, changesetId));
    expect(changeset?.status).toBe('published');
    const audits = await db.select().from(auditLog).where(eq(auditLog.action, 'publish'));
    expect(audits).toHaveLength(1);
    expect(purged).toEqual(['/v1/content']);
  });

  it('a second publish attempt on the same (now-published) changeset 409s — no second publishes row', async () => {
    const db = await createTestDb();
    const changesetId = await seedChangeset(db, 'in_review');
    const { purge, purged } = makePurge();

    const first = await publish(db, publisherSession(), changesetId, { purge, now: () => new Date('2026-07-18T10:00:00.000Z') });
    expect(first.blocked).toBe(false);
    purged.length = 0;

    await expect(publish(db, publisherSession(), changesetId, { purge })).rejects.toThrowError(
      expect.objectContaining({ status: 409 }),
    );

    expect(await db.select().from(publishes)).toHaveLength(1);
    expect(purged).toEqual([]);
  });
});
