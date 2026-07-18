import { describe, expect, it } from 'vitest';
import { categories, changesetItems, words } from '../drizzle/schema';
import { createWord, deleteWord, updateWord } from '../src/server/actions/words';
import { effectiveWords, openDraftFor } from '../src/server/changesets';
import type { Db } from '../src/server/db';
import type { Session } from '../src/server/session';
import { createTestDb } from './helpers/pglite';

/**
 * E3: word CRUD core (mirrors `test/category-actions.test.ts`'s shape for
 * `src/server/actions/words.ts`). Every mutation writes a `changeset_items`
 * patch, never the live `words` table (plan Global Constraint), is
 * `requireRole(session, 'editor')`-guarded, and validates candidate text
 * through the actual `wordSchema` from `@wordfall/content-schema` — never a
 * re-implementation.
 */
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

const VALID_INPUT = { text: 'DOG', hint: 'A loyal pet', difficulty: '' as const, enabled: true };

describe('word actions', () => {
  describe('createWord', () => {
    it('rejects a null session with 401 and writes nothing', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);

      await expect(createWord(db, null, 'animals', VALID_INPUT)).rejects.toThrowError(
        expect.objectContaining({ status: 401 }),
      );
      expect(await db.select().from(changesetItems)).toHaveLength(0);
    });

    it('an editor session can create a word patch (never touching the live `words` table)', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();

      const result = await createWord(db, session, 'animals', VALID_INPUT);

      expect(result.ok).toBe(true);
      expect(await db.select().from(words)).toHaveLength(0);
      const items = await db.select().from(changesetItems);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ entity: 'word', entityId: 'animals-dog' });
      expect(items[0]?.patch).toMatchObject({ id: 'animals-dog', categoryId: 'animals', text: 'DOG' });
    });

    it('derives the id from category id + slugified text, suffixing -2 on collision within the effective view', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();

      const first = await createWord(db, session, 'animals', VALID_INPUT);
      const second = await createWord(db, session, 'animals', { ...VALID_INPUT, hint: 'Another' });

      expect(first.ok).toBe(true);
      expect(second.ok).toBe(true);
      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveWords(db, changesetId, 'animals');
      expect(effective.map((w) => w.id).sort()).toEqual(['animals-dog', 'animals-dog-2']);
    });

    it('scopes id derivation to the target category: the same text in a different category does not collide', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'animals' });
      await seedLiveCategory(db, { id: 'sports', sortOrder: 1 });
      const session = makeSession();

      const inAnimals = await createWord(db, session, 'animals', VALID_INPUT);
      const inSports = await createWord(db, session, 'sports', VALID_INPUT);

      expect(inAnimals.ok).toBe(true);
      expect(inSports.ok).toBe(true);
      const changesetId = await openDraftFor(db, session);
      const animalsWords = await effectiveWords(db, changesetId, 'animals');
      const sportsWords = await effectiveWords(db, changesetId, 'sports');
      expect(animalsWords.map((w) => w.id)).toEqual(['animals-dog']);
      expect(sportsWords.map((w) => w.id)).toEqual(['sports-dog']);
    });

    it('validates text via the actual wordSchema: "A " (trailing whitespace) produces a `text` field error, writing nothing', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);

      const result = await createWord(db, makeSession(), 'animals', { ...VALID_INPUT, text: 'A ' });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fieldErrors).toHaveProperty('text');
      }
      expect(await db.select().from(changesetItems)).toHaveLength(0);
    });

    it('rejects a charset violation (accented character) with a field error on `text`', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);

      const result = await createWord(db, makeSession(), 'animals', { ...VALID_INPUT, text: 'CAFÉ' });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fieldErrors).toHaveProperty('text');
      }
    });

    it('rejects text under the 2-char minimum with a field error on `text`', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);

      const result = await createWord(db, makeSession(), 'animals', { ...VALID_INPUT, text: 'A' });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fieldErrors).toHaveProperty('text');
      }
    });

    it('rejects text over the 24-char maximum with a field error on `text`', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);

      const result = await createWord(db, makeSession(), 'animals', { ...VALID_INPUT, text: 'A'.repeat(25) });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fieldErrors).toHaveProperty('text');
      }
    });

    it('applies suggestDifficulty when the editor leaves difficulty on auto (empty string)', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();

      // ELEPHANT: 8 letters + 7 distinct = 15 -> medium.
      await createWord(db, session, 'animals', { text: 'ELEPHANT', hint: '', difficulty: '', enabled: true });

      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveWords(db, changesetId, 'animals');
      expect(effective[0]).toMatchObject({ text: 'ELEPHANT', difficulty: 'medium' });
    });

    it('respects an explicit difficulty override even when it disagrees with the suggestion', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();

      // CAT alone would suggest 'easy' (n=6); the editor explicitly overrides to 'hard'.
      await createWord(db, session, 'animals', { text: 'CAT', hint: '', difficulty: 'hard', enabled: true });

      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveWords(db, changesetId, 'animals');
      expect(effective[0]).toMatchObject({ text: 'CAT', difficulty: 'hard' });
    });
  });

  describe('updateWord', () => {
    it('rejects a null session with 401', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      await seedLiveWord(db);

      await expect(
        updateWord(db, null, 'animals', { id: 'animals-dog', ...VALID_INPUT }),
      ).rejects.toThrowError(expect.objectContaining({ status: 401 }));
    });

    it('writes a patch that overrides the live row, never touching `words` itself', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      await seedLiveWord(db);
      const session = makeSession();

      const result = await updateWord(db, session, 'animals', {
        id: 'animals-dog',
        text: 'DOG',
        hint: 'Loyal companion',
        difficulty: 'easy',
        enabled: false,
      });

      expect(result).toMatchObject({ ok: true });
      const [liveRow] = await db.select().from(words);
      expect(liveRow?.hint).toBe('');
      expect(liveRow?.enabled).toBe(true);
      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveWords(db, changesetId, 'animals');
      expect(effective[0]).toMatchObject({ hint: 'Loyal companion', enabled: false });
    });

    it('re-suggests difficulty when the editor clears it back to auto', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      await seedLiveWord(db, { text: 'DOG', difficulty: 'hard' });
      const session = makeSession();

      const result = await updateWord(db, session, 'animals', {
        id: 'animals-dog',
        text: 'DOG',
        hint: '',
        difficulty: '',
        enabled: true,
      });

      expect(result).toMatchObject({ ok: true });
      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveWords(db, changesetId, 'animals');
      // DOG: 3 letters + 3 distinct = 6 -> easy.
      expect(effective[0]).toMatchObject({ difficulty: 'easy' });
    });

    it('rejects an invalid text update with a field error on `text`, writing nothing new', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      await seedLiveWord(db);

      const result = await updateWord(db, makeSession(), 'animals', {
        id: 'animals-dog',
        text: 'B  C',
        hint: '',
        difficulty: '',
        enabled: true,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fieldErrors).toHaveProperty('text');
      }
      expect(await db.select().from(changesetItems)).toHaveLength(0);
    });
  });

  describe('deleteWord', () => {
    it('rejects a null session with 401', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      await seedLiveWord(db);

      await expect(deleteWord(db, null, 'animals', 'animals-dog')).rejects.toThrowError(
        expect.objectContaining({ status: 401 }),
      );
    });

    it('writes a `{deleted:true}` patch; the live row is untouched but hidden from the effective view', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      await seedLiveWord(db);
      const session = makeSession();

      await deleteWord(db, session, 'animals', 'animals-dog');

      const [liveRow] = await db.select().from(words);
      expect(liveRow).toBeDefined();
      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveWords(db, changesetId, 'animals');
      expect(effective).toHaveLength(0);
      const items = await db.select().from(changesetItems);
      expect(items[0]).toMatchObject({ entity: 'word', entityId: 'animals-dog', patch: { deleted: true } });
    });
  });
});
