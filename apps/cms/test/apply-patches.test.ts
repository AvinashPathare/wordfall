import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { applyChangesetPatches } from '../src/server/apply-patches';
import { openDraftFor, upsertPatch, upsertPatches } from '../src/server/changesets';
import type { PatchEntry } from '../src/server/changesets';
import { categories, words } from '../drizzle/schema';
import type { Db } from '../src/server/db';
import type { Session } from '../src/server/session';
import { createTestDb } from './helpers/pglite';

/**
 * E6: `applyChangesetPatches(tx, changesetId)` — the only writer of the live
 * `categories`/`words` tables reachable from a changeset's patches. Called
 * directly against a plain `Db` (not wrapped in its own `db.transaction`)
 * throughout this file: the function only needs `Db`'s query-builder shape,
 * and the real caller (`publishChangeset`, see `test/publish.test.ts`) is
 * what proves it also behaves correctly when handed an actual transaction
 * handle plus rolls back atomically with the rest of that transaction.
 */

function makeSession(overrides: Partial<Session> = {}): Session {
  return { userId: 'user-1', email: 'editor@example.com', role: 'editor', sso: true, ...overrides };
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

function wordPatch(categoryId: string, id: string, overrides: Partial<Record<string, unknown>> = {}): PatchEntry {
  return {
    entity: 'word',
    entityId: id,
    patch: {
      id,
      categoryId,
      text: 'DOG',
      hint: 'A loyal pet',
      difficulty: 'easy',
      enabled: true,
      ...overrides,
    },
  };
}

async function seedLiveCategory(db: Db, overrides: Partial<typeof categories.$inferInsert> = {}): Promise<void> {
  await db.insert(categories).values({
    id: 'animals',
    name: 'Animals',
    slug: 'animals',
    emoji: '🐶',
    color: VALID_COLOR,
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
    hint: 'A loyal pet',
    difficulty: 'easy',
    enabled: true,
    ...overrides,
  });
}

describe('applyChangesetPatches', () => {
  it('upserts a new category and a new word (create patches, no live rows)', async () => {
    const db = await createTestDb();
    const session = makeSession();
    const changesetId = await openDraftFor(db, session);
    await upsertPatches(db, changesetId, [
      categoryPatch('animals', { name: 'Animals' }),
      wordPatch('animals', 'animals-dog', { text: 'DOG' }),
    ]);

    await applyChangesetPatches(db, changesetId);

    const categoryRows = await db.select().from(categories);
    expect(categoryRows).toHaveLength(1);
    expect(categoryRows[0]).toMatchObject({ id: 'animals', name: 'Animals', color: VALID_COLOR });

    const wordRows = await db.select().from(words);
    expect(wordRows).toHaveLength(1);
    expect(wordRows[0]).toMatchObject({ id: 'animals-dog', categoryId: 'animals', text: 'DOG' });
  });

  it('applies an edit patch: overwrites every field of the existing live row', async () => {
    const db = await createTestDb();
    await seedLiveCategory(db, { name: 'Animals', emoji: '🐶' });
    await seedLiveWord(db, { text: 'DOG', hint: 'A loyal pet' });
    const session = makeSession();
    const changesetId = await openDraftFor(db, session);
    await upsertPatches(db, changesetId, [
      categoryPatch('animals', { name: 'Wild Animals', emoji: '🐯' }),
      wordPatch('animals', 'animals-dog', { text: 'PUPPY', hint: 'Baby dog' }),
    ]);

    await applyChangesetPatches(db, changesetId);

    const [category] = await db.select().from(categories).where(eq(categories.id, 'animals'));
    expect(category).toMatchObject({ name: 'Wild Animals', emoji: '🐯' });

    const [word] = await db.select().from(words).where(eq(words.id, 'animals-dog'));
    expect(word).toMatchObject({ text: 'PUPPY', hint: 'Baby dog' });
  });

  it('applies a word delete patch: the row is gone, its category is untouched', async () => {
    const db = await createTestDb();
    await seedLiveCategory(db);
    await seedLiveWord(db, { id: 'animals-dog' });
    await seedLiveWord(db, { id: 'animals-cat', text: 'CAT' });
    const session = makeSession();
    const changesetId = await openDraftFor(db, session);
    await upsertPatch(db, changesetId, 'word', 'animals-dog', { deleted: true });

    await applyChangesetPatches(db, changesetId);

    const wordRows = await db.select().from(words);
    expect(wordRows.map((row) => row.id)).toEqual(['animals-cat']);
    expect(await db.select().from(categories)).toHaveLength(1);
  });

  it('leaves every row with no patch in this changeset completely untouched', async () => {
    const db = await createTestDb();
    await seedLiveCategory(db, { id: 'animals', name: 'Animals' });
    await seedLiveCategory(db, { id: 'sports', name: 'Sports', sortOrder: 1 });
    await seedLiveWord(db, { id: 'animals-dog', categoryId: 'animals', text: 'DOG' });
    await seedLiveWord(db, { id: 'sports-ball', categoryId: 'sports', text: 'BALL' });
    const session = makeSession();
    const changesetId = await openDraftFor(db, session);
    // Only touches 'animals' / 'animals-dog' — 'sports' / 'sports-ball' carry no patch at all.
    await upsertPatches(db, changesetId, [
      categoryPatch('animals', { name: 'Renamed Animals' }),
      wordPatch('animals', 'animals-dog', { text: 'RENAMED' }),
    ]);

    await applyChangesetPatches(db, changesetId);

    const [sports] = await db.select().from(categories).where(eq(categories.id, 'sports'));
    expect(sports).toMatchObject({ name: 'Sports' });
    const [ball] = await db.select().from(words).where(eq(words.id, 'sports-ball'));
    expect(ball).toMatchObject({ text: 'BALL' });
  });

  it('a changeset with no patches at all is a no-op', async () => {
    const db = await createTestDb();
    await seedLiveCategory(db);
    await seedLiveWord(db);
    const session = makeSession();
    const changesetId = await openDraftFor(db, session);

    await applyChangesetPatches(db, changesetId);

    expect(await db.select().from(categories)).toHaveLength(1);
    expect(await db.select().from(words)).toHaveLength(1);
  });

  it('patches from a DIFFERENT changeset are never applied', async () => {
    const db = await createTestDb();
    const changesetIdA = await openDraftFor(db, makeSession({ email: 'a@example.com' }));
    const changesetIdB = await openDraftFor(db, makeSession({ email: 'b@example.com' }));
    await upsertPatches(db, changesetIdA, [categoryPatch('animals', { name: 'From A' })]);

    await applyChangesetPatches(db, changesetIdB);

    expect(await db.select().from(categories)).toHaveLength(0);
  });

  describe('FK-order / category-delete orphan guard', () => {
    it('deleting a category whose words were ALSO explicitly deleted in the same changeset: both gone, no FK error', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      await seedLiveWord(db, { id: 'animals-dog' });
      const session = makeSession();
      const changesetId = await openDraftFor(db, session);
      await upsertPatches(db, changesetId, [
        { entity: 'category', entityId: 'animals', patch: { deleted: true } },
        { entity: 'word', entityId: 'animals-dog', patch: { deleted: true } },
      ]);

      await expect(applyChangesetPatches(db, changesetId)).resolves.toBeUndefined();

      expect(await db.select().from(categories)).toHaveLength(0);
      expect(await db.select().from(words)).toHaveLength(0);
    });

    it('deleting a category WITHOUT explicit word-delete patches for its live words: the orphaned words are force-deleted too (the documented E2 gap this function guards against)', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      await seedLiveWord(db, { id: 'animals-dog' });
      await seedLiveWord(db, { id: 'animals-cat', text: 'CAT' });
      const session = makeSession();
      const changesetId = await openDraftFor(db, session);
      // Only the category is marked deleted — mirrors E2's `deleteCategory`,
      // which writes no word-delete patches at all for the category's words.
      await upsertPatch(db, changesetId, 'category', 'animals', { deleted: true });

      await expect(applyChangesetPatches(db, changesetId)).resolves.toBeUndefined();

      expect(await db.select().from(categories)).toHaveLength(0);
      expect(await db.select().from(words)).toHaveLength(0);
    });

    it('a word UPSERT patch that still points at a category being deleted in the same changeset is force-deleted, not inserted (would otherwise violate the FK)', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();
      const changesetId = await openDraftFor(db, session);
      await upsertPatches(db, changesetId, [
        { entity: 'category', entityId: 'animals', patch: { deleted: true } },
        wordPatch('animals', 'animals-new-word', { text: 'NEWWORD' }),
      ]);

      await expect(applyChangesetPatches(db, changesetId)).resolves.toBeUndefined();

      expect(await db.select().from(categories)).toHaveLength(0);
      expect(await db.select().from(words)).toHaveLength(0);
    });

    it('an unrelated live category and its words survive a sibling category being deleted', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'animals' });
      await seedLiveCategory(db, { id: 'sports', sortOrder: 1 });
      await seedLiveWord(db, { id: 'animals-dog', categoryId: 'animals' });
      await seedLiveWord(db, { id: 'sports-ball', categoryId: 'sports', text: 'BALL' });
      const session = makeSession();
      const changesetId = await openDraftFor(db, session);
      await upsertPatch(db, changesetId, 'category', 'animals', { deleted: true });

      await applyChangesetPatches(db, changesetId);

      const categoryRows = await db.select().from(categories);
      expect(categoryRows.map((row) => row.id)).toEqual(['sports']);
      const wordRows = await db.select().from(words);
      expect(wordRows.map((row) => row.id)).toEqual(['sports-ball']);
    });

    it('creating a category and a word for it in the SAME changeset: the category is upserted before the word that references it (no FK error)', async () => {
      const db = await createTestDb();
      const session = makeSession();
      const changesetId = await openDraftFor(db, session);
      await upsertPatches(db, changesetId, [
        categoryPatch('brand-new', { name: 'Brand New' }),
        wordPatch('brand-new', 'brand-new-word', { text: 'FRESH' }),
      ]);

      await expect(applyChangesetPatches(db, changesetId)).resolves.toBeUndefined();

      expect(await db.select().from(categories)).toHaveLength(1);
      const wordRows = await db.select().from(words);
      expect(wordRows).toHaveLength(1);
      expect(wordRows[0]).toMatchObject({ id: 'brand-new-word', categoryId: 'brand-new' });
    });
  });
});
