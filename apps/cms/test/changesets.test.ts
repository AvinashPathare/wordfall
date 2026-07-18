import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { categories, changesetItems, changesets, words } from '../drizzle/schema';
import {
  effectiveCategories,
  effectiveWords,
  findOpenDraftFor,
  listPatches,
  openDraftFor,
  upsertPatch,
} from '../src/server/changesets';
import type { Db } from '../src/server/db';
import type { Session } from '../src/server/session';
import { createTestDb } from './helpers/pglite';

function makeSession(overrides: Partial<Session> = {}): Session {
  return { userId: 'user-1', email: 'editor@example.com', role: 'editor', sso: true, ...overrides };
}

async function seedLiveCategory(
  db: Db,
  overrides: Partial<typeof categories.$inferInsert> = {},
): Promise<void> {
  await db.insert(categories).values({
    id: 'animals',
    name: 'Animals',
    slug: 'animals',
    emoji: '🐶',
    color: '#A78BFA',
    sortOrder: 0,
    enabled: true,
    locale: 'en',
    ...overrides,
  });
}

async function seedLiveWord(db: Db, overrides: Partial<typeof words.$inferInsert> = {}): Promise<void> {
  await db.insert(words).values({
    id: 'animals-dog',
    categoryId: 'animals',
    text: 'DOG',
    hint: '',
    difficulty: 'easy',
    enabled: true,
    ...overrides,
  });
}

describe('changesets.ts overlay API', () => {
  describe('openDraftFor', () => {
    it('creates one draft changeset for an author with no existing draft', async () => {
      const db = await createTestDb();
      const session = makeSession();

      const changesetId = await openDraftFor(db, session);

      const rows = await db.select().from(changesets);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: changesetId, author: 'editor@example.com', status: 'draft' });
    });

    it('reuses the same draft on a second call (author + status draft)', async () => {
      const db = await createTestDb();
      const session = makeSession();

      const first = await openDraftFor(db, session);
      const second = await openDraftFor(db, session);

      expect(second).toBe(first);
      const rows = await db.select().from(changesets);
      expect(rows).toHaveLength(1);
    });

    it('gives different authors different drafts', async () => {
      const db = await createTestDb();

      const a = await openDraftFor(db, makeSession({ email: 'a@example.com' }));
      const b = await openDraftFor(db, makeSession({ email: 'b@example.com' }));

      expect(a).not.toBe(b);
      const rows = await db.select().from(changesets);
      expect(rows).toHaveLength(2);
    });

    it('opens a NEW draft when the author only has a non-draft (in_review) changeset', async () => {
      const db = await createTestDb();
      const session = makeSession();
      const [existing] = await db
        .insert(changesets)
        .values({ author: session.email, status: 'in_review' })
        .returning();
      if (!existing) throw new Error('seed insert returned no row');

      const changesetId = await openDraftFor(db, session);

      expect(changesetId).not.toBe(existing.id);
      const rows = await db.select().from(changesets).where(eq(changesets.author, session.email));
      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.id === changesetId)?.status).toBe('draft');
    });

    it('keys on session.email, not session.userId', async () => {
      const db = await createTestDb();
      // Google-SSO-shaped session: userId is a provider sub, NOT the email.
      const session = makeSession({ userId: 'google-oauth2|1234567890', email: 'sso-user@example.com' });

      await openDraftFor(db, session);

      const rows = await db.select().from(changesets);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.author).toBe('sso-user@example.com');
    });
  });

  describe('findOpenDraftFor', () => {
    it('returns null (without creating anything) when the author has no draft yet', async () => {
      const db = await createTestDb();
      const session = makeSession();

      await expect(findOpenDraftFor(db, session)).resolves.toBeNull();
      const rows = await db.select().from(changesets);
      expect(rows).toHaveLength(0);
    });

    it('returns the existing draft id once one has been opened', async () => {
      const db = await createTestDb();
      const session = makeSession();
      const changesetId = await openDraftFor(db, session);

      await expect(findOpenDraftFor(db, session)).resolves.toBe(changesetId);
    });
  });

  describe('upsertPatch', () => {
    it('inserts a changeset_items row for a new (entity, entityId)', async () => {
      const db = await createTestDb();
      const changesetId = await openDraftFor(db, makeSession());

      await upsertPatch(db, changesetId, 'category', 'animals', { id: 'animals', name: 'Animals' });

      const rows = await db.select().from(changesetItems);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        changesetId,
        entity: 'category',
        entityId: 'animals',
        patch: { id: 'animals', name: 'Animals' },
      });
    });

    it('a second write for the same (changeset, entity, entityId) REPLACES the first, not appends', async () => {
      const db = await createTestDb();
      const changesetId = await openDraftFor(db, makeSession());

      await upsertPatch(db, changesetId, 'category', 'animals', { id: 'animals', name: 'Animals' });
      await upsertPatch(db, changesetId, 'category', 'animals', { id: 'animals', name: 'Renamed' });

      const rows = await db.select().from(changesetItems);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.patch).toEqual({ id: 'animals', name: 'Renamed' });
    });

    it('does not disturb a different entityId or entity in the same changeset', async () => {
      const db = await createTestDb();
      const changesetId = await openDraftFor(db, makeSession());

      await upsertPatch(db, changesetId, 'category', 'animals', { id: 'animals' });
      await upsertPatch(db, changesetId, 'category', 'sports', { id: 'sports' });
      await upsertPatch(db, changesetId, 'word', 'animals', { id: 'animals', text: 'DOG' });

      await upsertPatch(db, changesetId, 'category', 'animals', { id: 'animals', name: 'Renamed' });

      const rows = await db.select().from(changesetItems);
      expect(rows).toHaveLength(3);
    });

    it('is race-safe at the DB level: a raw duplicate INSERT for the same (changeset, entity, entityId) triple, bypassing upsertPatch entirely, fails unique_violation 23505 against the backing index', async () => {
      // E2 review fix: `upsertPatch`/`upsertPatches` are the only INTENDED
      // writers, but the invariant they rely on ("at most one row per
      // triple") must hold at the DB level too — otherwise two concurrent
      // callers that each raced past an application-level check (the
      // original delete-then-insert-in-a-transaction implementation had
      // exactly this gap) could both insert and leave duplicates behind.
      // This proves the migration 0003 unique index is real by going
      // around `upsertPatch` and inserting directly.
      const db = await createTestDb();
      const changesetId = await openDraftFor(db, makeSession());
      await db.insert(changesetItems).values({ changesetId, entity: 'category', entityId: 'animals', patch: { id: 'animals' } });

      let caught: unknown;
      try {
        await db
          .insert(changesetItems)
          .values({ changesetId, entity: 'category', entityId: 'animals', patch: { id: 'animals', name: 'Duplicate' } });
      } catch (error) {
        caught = error;
      }

      // Same assertion shape as test/db.test.ts's other constraint-violation
      // tests: drizzle wraps the driver error in a `DrizzleQueryError` whose
      // `.message` alone can't distinguish this from an unrelated failure,
      // so assert the real Postgres error (surfaced under `.cause` by
      // PGlite) by its specific code and constraint name.
      expect(caught).toBeInstanceOf(Error);
      const pgError = (caught as { cause?: unknown }).cause;
      expect(pgError).toMatchObject({
        code: '23505', // unique_violation
        constraint: 'changeset_items_changeset_entity_entity_id_idx',
      });

      const rows = await db.select().from(changesetItems);
      expect(rows).toHaveLength(1);
    });

    it('a delete patch is `{ deleted: true }`', async () => {
      const db = await createTestDb();
      const changesetId = await openDraftFor(db, makeSession());

      await upsertPatch(db, changesetId, 'category', 'animals', { deleted: true });

      const rows = await db.select().from(changesetItems);
      expect(rows[0]?.patch).toEqual({ deleted: true });
    });
  });

  describe('listPatches', () => {
    it('returns every changeset_items row for the given changeset only', async () => {
      const db = await createTestDb();
      const changesetIdA = await openDraftFor(db, makeSession({ email: 'a@example.com' }));
      const changesetIdB = await openDraftFor(db, makeSession({ email: 'b@example.com' }));

      await upsertPatch(db, changesetIdA, 'category', 'animals', { id: 'animals' });
      await upsertPatch(db, changesetIdB, 'category', 'sports', { id: 'sports' });

      const patches = await listPatches(db, changesetIdA);
      expect(patches).toHaveLength(1);
      expect(patches[0]).toMatchObject({ entity: 'category', entityId: 'animals' });
    });

    it('returns an empty array for a changeset with no patches', async () => {
      const db = await createTestDb();
      const changesetId = await openDraftFor(db, makeSession());

      await expect(listPatches(db, changesetId)).resolves.toEqual([]);
    });
  });

  describe('effectiveCategories', () => {
    it('returns live rows sorted by (sortOrder, id) when there are no patches', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'sports', name: 'Sports', sortOrder: 1 });
      await seedLiveCategory(db, { id: 'animals', name: 'Animals', sortOrder: 0 });
      const changesetId = await openDraftFor(db, makeSession());

      const effective = await effectiveCategories(db, changesetId);

      expect(effective.map((c) => c.id)).toEqual(['animals', 'sports']);
    });

    it('a create patch (entityId not live) appears in the effective view', async () => {
      const db = await createTestDb();
      const changesetId = await openDraftFor(db, makeSession());
      await upsertPatch(db, changesetId, 'category', 'movies', {
        id: 'movies',
        name: 'Movies',
        slug: 'movies',
        emoji: '🎬',
        color: '#A78BFA',
        sortOrder: 0,
        enabled: true,
        locale: 'en',
      });

      const effective = await effectiveCategories(db, changesetId);

      expect(effective).toHaveLength(1);
      expect(effective[0]).toMatchObject({ id: 'movies', name: 'Movies' });
    });

    it('an edit patch overrides the live row fields', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const changesetId = await openDraftFor(db, makeSession());
      await upsertPatch(db, changesetId, 'category', 'animals', {
        id: 'animals',
        name: 'Wild Animals',
        slug: 'animals',
        emoji: '🐯',
        color: '#A78BFA',
        sortOrder: 0,
        enabled: true,
        locale: 'en',
      });

      const effective = await effectiveCategories(db, changesetId);

      expect(effective).toHaveLength(1);
      expect(effective[0]).toMatchObject({ id: 'animals', name: 'Wild Animals', emoji: '🐯' });
    });

    it('a `{deleted:true}` patch hides the live row entirely', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'animals' });
      await seedLiveCategory(db, { id: 'sports', sortOrder: 1 });
      const changesetId = await openDraftFor(db, makeSession());
      await upsertPatch(db, changesetId, 'category', 'animals', { deleted: true });

      const effective = await effectiveCategories(db, changesetId);

      expect(effective.map((c) => c.id)).toEqual(['sports']);
    });

    it('sorts by (sortOrder, id) across a mix of live rows and patches, tie-breaking by id', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'zebra', name: 'Zebra', sortOrder: 5 });
      await seedLiveCategory(db, { id: 'animals', name: 'Animals', sortOrder: 5 });
      const changesetId = await openDraftFor(db, makeSession());
      await upsertPatch(db, changesetId, 'category', 'movies', {
        id: 'movies',
        name: 'Movies',
        slug: 'movies',
        emoji: '🎬',
        color: '#A78BFA',
        sortOrder: 1,
        enabled: true,
        locale: 'en',
      });

      const effective = await effectiveCategories(db, changesetId);

      expect(effective.map((c) => c.id)).toEqual(['movies', 'animals', 'zebra']);
    });

    it('patches from a different changeset are never applied', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'animals', name: 'Animals' });
      const changesetIdA = await openDraftFor(db, makeSession({ email: 'a@example.com' }));
      const changesetIdB = await openDraftFor(db, makeSession({ email: 'b@example.com' }));
      await upsertPatch(db, changesetIdA, 'category', 'animals', {
        id: 'animals',
        name: 'Renamed by A',
        slug: 'animals',
        emoji: '🐶',
        color: '#A78BFA',
        sortOrder: 0,
        enabled: true,
        locale: 'en',
      });

      const effectiveB = await effectiveCategories(db, changesetIdB);

      expect(effectiveB[0]).toMatchObject({ id: 'animals', name: 'Animals' });
    });
  });

  describe('effectiveWords', () => {
    it('returns live word rows for the category, sorted by id, when there are no patches', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'animals' });
      await seedLiveWord(db, { id: 'animals-dog', categoryId: 'animals', text: 'DOG' });
      await seedLiveWord(db, { id: 'animals-cat', categoryId: 'animals', text: 'CAT' });
      const changesetId = await openDraftFor(db, makeSession());

      const effective = await effectiveWords(db, changesetId, 'animals');

      expect(effective.map((w) => w.id)).toEqual(['animals-cat', 'animals-dog']);
    });

    it('a create patch (entityId not live) appears in the effective view', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'animals' });
      const changesetId = await openDraftFor(db, makeSession());
      await upsertPatch(db, changesetId, 'word', 'animals-dog', {
        id: 'animals-dog',
        categoryId: 'animals',
        text: 'DOG',
        hint: '',
        difficulty: 'easy',
        enabled: true,
      });

      const effective = await effectiveWords(db, changesetId, 'animals');

      expect(effective).toHaveLength(1);
      expect(effective[0]).toMatchObject({ id: 'animals-dog', text: 'DOG' });
    });

    it('an edit patch overrides the live word row fields', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'animals' });
      await seedLiveWord(db, { id: 'animals-dog', categoryId: 'animals', text: 'DOG' });
      const changesetId = await openDraftFor(db, makeSession());
      await upsertPatch(db, changesetId, 'word', 'animals-dog', {
        id: 'animals-dog',
        categoryId: 'animals',
        text: 'PUPPY',
        hint: 'Baby dog',
        difficulty: 'medium',
        enabled: true,
      });

      const effective = await effectiveWords(db, changesetId, 'animals');

      expect(effective).toHaveLength(1);
      expect(effective[0]).toMatchObject({ text: 'PUPPY', hint: 'Baby dog', difficulty: 'medium' });
    });

    it('a `{deleted:true}` patch hides the live word row entirely', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'animals' });
      await seedLiveWord(db, { id: 'animals-dog', categoryId: 'animals', text: 'DOG' });
      await seedLiveWord(db, { id: 'animals-cat', categoryId: 'animals', text: 'CAT' });
      const changesetId = await openDraftFor(db, makeSession());
      await upsertPatch(db, changesetId, 'word', 'animals-dog', { deleted: true });

      const effective = await effectiveWords(db, changesetId, 'animals');

      expect(effective.map((w) => w.id)).toEqual(['animals-cat']);
    });

    it('never leaks another category\'s live words or patches (cross-category isolation)', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'animals' });
      await seedLiveCategory(db, { id: 'sports', sortOrder: 1 });
      await seedLiveWord(db, { id: 'animals-dog', categoryId: 'animals', text: 'DOG' });
      await seedLiveWord(db, { id: 'sports-ball', categoryId: 'sports', text: 'BALL' });
      const changesetId = await openDraftFor(db, makeSession());
      // A word patch belonging to a DIFFERENT category, in the SAME changeset.
      await upsertPatch(db, changesetId, 'word', 'sports-bat', {
        id: 'sports-bat',
        categoryId: 'sports',
        text: 'BAT',
        hint: '',
        difficulty: 'easy',
        enabled: true,
      });

      const effectiveAnimals = await effectiveWords(db, changesetId, 'animals');
      const effectiveSports = await effectiveWords(db, changesetId, 'sports');

      expect(effectiveAnimals.map((w) => w.id)).toEqual(['animals-dog']);
      // Code-point order: 'sports-ball' < 'sports-bat' ('l' < 't').
      expect(effectiveSports.map((w) => w.id)).toEqual(['sports-ball', 'sports-bat']);
    });

    it('patches from a different changeset are never applied', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'animals' });
      const changesetIdA = await openDraftFor(db, makeSession({ email: 'a@example.com' }));
      const changesetIdB = await openDraftFor(db, makeSession({ email: 'b@example.com' }));
      await upsertPatch(db, changesetIdA, 'word', 'animals-dog', {
        id: 'animals-dog',
        categoryId: 'animals',
        text: 'DOG',
        hint: '',
        difficulty: 'easy',
        enabled: true,
      });

      const effectiveB = await effectiveWords(db, changesetIdB, 'animals');

      expect(effectiveB).toHaveLength(0);
    });
  });
});
