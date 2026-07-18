import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { categories, changesetItems, words } from '../drizzle/schema';
import { importWordsCsv } from '../src/server/actions/import';
import { effectiveWords, listPatches, openDraftFor } from '../src/server/changesets';
import { suggestDifficulty } from '../src/lib/suggest-difficulty';
import type { Db } from '../src/server/db';
import type { Session } from '../src/server/session';
import { createTestDb } from './helpers/pglite';

/**
 * E4: `importWordsCsv` (`src/server/actions/import.ts`) — the transactional
 * half of bulk CSV import. Mirrors `test/word-actions.test.ts`'s shape:
 * `requireRole(session, 'editor')`-guarded, never touches the live `words`
 * table, and proves the all-or-nothing invariant (F-CMS-03) at the DB layer
 * directly — `listPatches` count is 0 after any failed import, not just "the
 * function returned an error".
 */

const fixturesDir = path.join(__dirname, 'fixtures');

function loadFixture(name: string): string {
  return readFileSync(path.join(fixturesDir, name), 'utf8');
}

const badFixtureCsv = loadFixture('words-with-2-bad-rows.csv');
const cleanFixtureCsv = loadFixture('words-clean.csv');

function makeSession(overrides: Partial<Session> = {}): Session {
  return { userId: 'user-1', email: 'editor@example.com', role: 'editor', sso: true, ...overrides };
}

async function seedLiveCategory(db: Db, overrides: Partial<typeof categories.$inferInsert> = {}): Promise<void> {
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

describe('importWordsCsv', () => {
  it('rejects a null session with 401 and writes nothing', async () => {
    const db = await createTestDb();
    await seedLiveCategory(db);

    await expect(importWordsCsv(db, null, 'animals', cleanFixtureCsv)).rejects.toThrowError(
      expect.objectContaining({ status: 401 }),
    );
    expect(await db.select().from(changesetItems)).toHaveLength(0);
  });

  it('404s for a category that does not exist in the effective view', async () => {
    const db = await createTestDb();
    const session = makeSession();

    await expect(importWordsCsv(db, session, 'nonexistent', cleanFixtureCsv)).rejects.toThrowError(
      expect.objectContaining({ status: 404 }),
    );
    expect(await db.select().from(changesetItems)).toHaveLength(0);
  });

  describe('all-or-nothing (F-CMS-03)', () => {
    it('the bad fixture (rows 3 & 7 invalid) writes ZERO patches and reports exactly those two rows', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();

      const result = await importWordsCsv(db, session, 'animals', badFixtureCsv);

      expect(result).toHaveProperty('errors');
      if ('errors' in result) {
        expect(result.errors.map((e) => e.row)).toEqual([3, 7]);
        for (const error of result.errors) {
          expect(error.reason.length).toBeGreaterThan(0);
        }
      }

      const changesetId = await openDraftFor(db, session);
      expect(await listPatches(db, changesetId)).toHaveLength(0);
      expect(await db.select().from(words)).toHaveLength(0);
    });

    it('a header-invalid CSV also writes zero patches', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();

      const result = await importWordsCsv(db, session, 'animals', 'word,tip,level\nZULU,,easy\n');

      expect(result).toHaveProperty('errors');
      const changesetId = await openDraftFor(db, session);
      expect(await listPatches(db, changesetId)).toHaveLength(0);
    });
  });

  describe('success path', () => {
    it('the clean fixture writes all 5 rows as word patches in one call, never touching the live `words` table', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();

      const result = await importWordsCsv(db, session, 'animals', cleanFixtureCsv);

      expect(result).toMatchObject({ imported: 5 });
      expect(await db.select().from(words)).toHaveLength(0);

      const changesetId = await openDraftFor(db, session);
      const patches = await listPatches(db, changesetId);
      expect(patches).toHaveLength(5);
      expect(patches.every((p) => p.entity === 'word')).toBe(true);

      const effective = await effectiveWords(db, changesetId, 'animals');
      expect(effective.map((w) => w.text).sort()).toEqual(
        ['LIMA VICTOR', 'NOVEMBER GOLF', 'OSCAR KILO', 'SIERRA MIKE', 'YANKEE ROMEO'].sort(),
      );
      // Every imported word defaults to enabled (the CSV format has no enabled column).
      expect(effective.every((w) => w.enabled === true)).toBe(true);
    });

    it('fills empty difficulty cells via suggestDifficulty, and leaves explicit values untouched', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();

      await importWordsCsv(db, session, 'animals', cleanFixtureCsv);

      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveWords(db, changesetId, 'animals');

      const sierraMike = effective.find((w) => w.text === 'SIERRA MIKE'); // explicit "easy" in the fixture
      expect(sierraMike?.difficulty).toBe('easy');

      const yankeeRomeo = effective.find((w) => w.text === 'YANKEE ROMEO'); // empty cell -> auto
      expect(yankeeRomeo?.difficulty).toBe(suggestDifficulty('YANKEE ROMEO'));

      const limaVictor = effective.find((w) => w.text === 'LIMA VICTOR'); // explicit "hard"
      expect(limaVictor?.difficulty).toBe('hard');
    });

    it('derives ids as categoryId + slugified text, suffixing -2 on a within-import slug collision', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();

      // "ALPHA BRAVO" and "ALPHA-BRAVO" are DISTINCT normalized texts (the
      // hyphen survives normalizeWordText) but slugify() maps both to the
      // same "alpha-bravo" base -- proving the sequential deriveUniqueId
      // suffixing the action does (mirroring words.ts's createWord) holds
      // across a whole-file import, not just one word at a time.
      const csv = 'text,hint,difficulty\nALPHA BRAVO,,easy\nALPHA-BRAVO,,easy\n';

      const result = await importWordsCsv(db, session, 'animals', csv);

      expect(result).toMatchObject({ imported: 2 });
      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveWords(db, changesetId, 'animals');
      expect(effective.map((w) => w.id).sort()).toEqual(['animals-alpha-bravo', 'animals-alpha-bravo-2']);
    });

    it('derives ids unique against the effective view, not just against the file being imported', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      // Live id is "animals-zulu" (slugify("ZULU")).
      await seedLiveWord(db, { id: 'animals-zulu', text: 'ZULU' });
      const session = makeSession();

      // "Zulu'" slugifies to the SAME base ("zulu") as the live word above
      // (slugify strips the apostrophe, same as `words.ts`'s own scheme) but
      // is a DIFFERENT normalized text ("zulu'" vs "zulu" -- the apostrophe
      // survives `normalizeWordText`), so it is schema-valid and not caught
      // by duplicate-against-effective. Proves `deriveUniqueId` is seeded
      // from the effective view's ids (not starting empty per import).
      const csv = "text,hint,difficulty\nZulu',,medium\n";
      const result = await importWordsCsv(db, session, 'animals', csv);

      expect(result).toMatchObject({ imported: 1 });
      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveWords(db, changesetId, 'animals');
      const imported = effective.find((w) => w.text === "Zulu'");
      expect(imported?.id).toBe('animals-zulu-2');
    });
  });

  describe('duplicate-against-the-category\'s-effective-words', () => {
    it('blocks an import whose text (normalized) already exists in the category, writing nothing', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      await seedLiveWord(db, { id: 'animals-zulu', text: 'ZULU', difficulty: 'easy' });
      const session = makeSession();

      // Same normalized text as the existing live word, different case/spacing.
      const csv = 'text,hint,difficulty\nzulu,,medium\nQUEBEC ALPHA,,easy\n';
      const result = await importWordsCsv(db, session, 'animals', csv);

      expect(result).toHaveProperty('errors');
      if ('errors' in result) {
        expect(result.errors.some((e) => e.row === 2)).toBe(true);
        expect(result.errors.find((e) => e.row === 2)?.reason).toMatch(/duplicate/i);
      }

      const changesetId = await openDraftFor(db, session);
      expect(await listPatches(db, changesetId)).toHaveLength(0);
    });

    it('an existing word only PATCHED (not live) in this changeset also counts as already-existing', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();
      const changesetId = await openDraftFor(db, session);
      await importWordsCsv(db, session, 'animals', 'text,hint,difficulty\nZULU,,easy\n');

      const csv = 'text,hint,difficulty\nzulu,,medium\n';
      const result = await importWordsCsv(db, session, 'animals', csv);

      expect(result).toHaveProperty('errors');
      const patchesAfter = await listPatches(db, changesetId);
      // Still just the one ZULU patch from the first import -- the second
      // (all-or-nothing, rejected) import added nothing.
      expect(patchesAfter).toHaveLength(1);
    });
  });
});
