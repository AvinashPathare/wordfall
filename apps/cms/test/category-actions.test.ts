import { describe, expect, it } from 'vitest';
import { categories, changesetItems } from '../drizzle/schema';
import {
  createCategory,
  deleteCategory,
  reorderCategories,
  toggleCategoryEnabled,
  updateCategory,
} from '../src/server/actions/categories';
import { effectiveCategories, openDraftFor } from '../src/server/changesets';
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

const VALID_INPUT = { name: 'Animals', emoji: '🐶', color: '#A78BFA', enabled: true };

describe('category actions', () => {
  describe('createCategory', () => {
    it('rejects a null session with 401 and writes nothing', async () => {
      const db = await createTestDb();

      await expect(createCategory(db, null, VALID_INPUT)).rejects.toThrowError(
        expect.objectContaining({ status: 401 }),
      );
      expect(await db.select().from(changesetItems)).toHaveLength(0);
    });

    it('an editor session can create a category patch (never touching the live `categories` table)', async () => {
      const db = await createTestDb();
      const session = makeSession();

      const result = await createCategory(db, session, VALID_INPUT);

      expect(result.ok).toBe(true);
      expect(await db.select().from(categories)).toHaveLength(0);
      const items = await db.select().from(changesetItems);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ entity: 'category', entityId: 'animals' });
      expect(items[0]?.patch).toMatchObject({ id: 'animals', name: 'Animals', slug: 'animals', emoji: '🐶' });
    });

    it('derives a unique slug id from the name, suffixing -2 on collision within the effective view', async () => {
      const db = await createTestDb();
      const session = makeSession();

      const first = await createCategory(db, session, VALID_INPUT);
      const second = await createCategory(db, session, { ...VALID_INPUT, emoji: '🐱' });

      expect(first.ok).toBe(true);
      expect(second.ok).toBe(true);
      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveCategories(db, changesetId);
      expect(effective.map((c) => c.id).sort()).toEqual(['animals', 'animals-2']);
    });

    it('accepts #A78BFA (contrast ratio >= 4.5 against Night)', async () => {
      const db = await createTestDb();
      const result = await createCategory(db, makeSession(), { ...VALID_INPUT, color: '#A78BFA' });

      expect(result).toMatchObject({ ok: true });
    });

    it('rejects #3B2B4E (contrast ratio < 4.5 against Night) with a field error on `color`, writing nothing', async () => {
      const db = await createTestDb();

      const result = await createCategory(db, makeSession(), { ...VALID_INPUT, color: '#3B2B4E' });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fieldErrors).toHaveProperty('color');
      }
      expect(await db.select().from(changesetItems)).toHaveLength(0);
    });

    it('rejects an invalid hex color shape via categorySchema, field error on `color`', async () => {
      const db = await createTestDb();

      const result = await createCategory(db, makeSession(), { ...VALID_INPUT, color: 'not-a-color' });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fieldErrors).toHaveProperty('color');
      }
    });

    it('rejects an empty name via categorySchema, field error on `name`', async () => {
      const db = await createTestDb();

      const result = await createCategory(db, makeSession(), { ...VALID_INPUT, name: '' });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fieldErrors).toHaveProperty('name');
      }
    });

    it('assigns new categories a sortOrder after every existing effective row', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'zoo', sortOrder: 3 });
      const session = makeSession();

      await createCategory(db, session, { ...VALID_INPUT, name: 'Sports' });

      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveCategories(db, changesetId);
      const created = effective.find((c) => c.id === 'sports');
      expect(created?.sortOrder).toBe(4);
    });
  });

  describe('updateCategory', () => {
    it('rejects a null session with 401', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);

      await expect(updateCategory(db, null, { id: 'animals', ...VALID_INPUT })).rejects.toThrowError(
        expect.objectContaining({ status: 401 }),
      );
    });

    it('writes a patch that overrides the live row, never touching `categories` itself', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();

      const result = await updateCategory(db, session, {
        id: 'animals',
        name: 'Wild Animals',
        emoji: '🐯',
        color: '#A78BFA',
        enabled: true,
      });

      expect(result).toMatchObject({ ok: true });
      const [liveRow] = await db.select().from(categories);
      expect(liveRow?.name).toBe('Animals');
      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveCategories(db, changesetId);
      expect(effective[0]).toMatchObject({ name: 'Wild Animals', emoji: '🐯' });
    });

    it('rejects a contrast-failing color update with a field error on `color`', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);

      const result = await updateCategory(db, makeSession(), {
        id: 'animals',
        name: 'Animals',
        emoji: '🐶',
        color: '#3B2B4E',
        enabled: true,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fieldErrors).toHaveProperty('color');
      }
    });
  });

  describe('deleteCategory', () => {
    it('rejects a null session with 401', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);

      await expect(deleteCategory(db, null, 'animals')).rejects.toThrowError(
        expect.objectContaining({ status: 401 }),
      );
    });

    it('writes a `{deleted:true}` patch; the live row is untouched but hidden from the effective view', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);
      const session = makeSession();

      await deleteCategory(db, session, 'animals');

      const [liveRow] = await db.select().from(categories);
      expect(liveRow).toBeDefined();
      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveCategories(db, changesetId);
      expect(effective).toHaveLength(0);
    });
  });

  describe('toggleCategoryEnabled', () => {
    it('rejects a null session with 401', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db);

      await expect(toggleCategoryEnabled(db, null, 'animals', false)).rejects.toThrowError(
        expect.objectContaining({ status: 401 }),
      );
    });

    it('flips `enabled` while preserving every other field (full-state patch)', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { emoji: '🐶', color: '#A78BFA' });
      const session = makeSession();

      const result = await toggleCategoryEnabled(db, session, 'animals', false);

      expect(result).toMatchObject({ ok: true });
      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveCategories(db, changesetId);
      expect(effective[0]).toMatchObject({ id: 'animals', enabled: false, emoji: '🐶', color: '#A78BFA' });
    });
  });

  describe('reorderCategories', () => {
    it('rejects a null session with 401', async () => {
      const db = await createTestDb();

      await expect(reorderCategories(db, null, ['a', 'b'])).rejects.toThrowError(
        expect.objectContaining({ status: 401 }),
      );
    });

    it('writes sortOrder patches only for rows whose position actually changed', async () => {
      const db = await createTestDb();
      await seedLiveCategory(db, { id: 'a', name: 'A', sortOrder: 0 });
      await seedLiveCategory(db, { id: 'b', name: 'B', sortOrder: 1 });
      await seedLiveCategory(db, { id: 'c', name: 'C', sortOrder: 2 });
      const session = makeSession();

      // New order: A stays first (index 0, unchanged); C moves to index 1; B moves to index 2.
      const result = await reorderCategories(db, session, ['a', 'c', 'b']);

      expect(result).toMatchObject({ ok: true });
      const items = await db.select().from(changesetItems);
      const patchedIds = items.filter((item) => item.entity === 'category').map((item) => item.entityId).sort();
      expect(patchedIds).toEqual(['b', 'c']);

      const changesetId = await openDraftFor(db, session);
      const effective = await effectiveCategories(db, changesetId);
      expect(effective.map((c) => c.id)).toEqual(['a', 'c', 'b']);
    });
  });
});
