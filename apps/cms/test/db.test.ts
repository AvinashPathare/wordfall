import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { categories, publishes, words } from '../drizzle/schema';
import { createTestDb } from './helpers/pglite';

describe('drizzle schema + PGlite migrations', () => {
  it('applies migrations and round-trips a category + word', async () => {
    const db = await createTestDb();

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

    const rows = await db.select().from(words).where(eq(words.id, 'dog'));

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'dog',
      categoryId: 'animals',
      text: 'DOG',
      hint: 'A loyal pet',
      difficulty: 'easy',
      enabled: true,
    });
  });

  it('auto-increments publishes.contentVersion as a serial', async () => {
    const db = await createTestDb();

    const [first] = await db
      .insert(publishes)
      .values({ payload: { schemaVersion: '1.1' }, payloadSha: 'sha-1', publishedBy: 'admin@example.com' })
      .returning();

    const [second] = await db
      .insert(publishes)
      .values({ payload: { schemaVersion: '1.1' }, payloadSha: 'sha-2', publishedBy: 'admin@example.com' })
      .returning();

    expect(first?.contentVersion).toBeDefined();
    expect(second?.contentVersion).toBe((first?.contentVersion ?? 0) + 1);
  });

  it('rejects a word whose categoryId has no category row', async () => {
    const db = await createTestDb();

    await expect(
      db.insert(words).values({
        id: 'orphan',
        categoryId: 'does-not-exist',
        text: 'ORPHAN',
        hint: '',
        difficulty: 'easy',
        enabled: true,
      }),
    ).rejects.toThrow();
  });
});
