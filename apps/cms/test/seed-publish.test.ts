import { describe, expect, it } from 'vitest';
import { categories, publishes, words } from '../drizzle/schema';
import { seedPublish } from '../scripts/seed-publish';
import { createTestDb } from './helpers/pglite';

describe('seedPublish', () => {
  it('empty DB: seeds one disabled starter category (with one enabled word) and publishes v1 with a parseable payload', async () => {
    const db = await createTestDb();

    const result = await seedPublish(db, { purge: async () => {} });

    expect(result.contentVersion).toBe(1);
    expect(result.etag).toMatch(/^"v1-[0-9a-f]{8}"$/);

    const cats = await db.select().from(categories);
    expect(cats).toHaveLength(1);
    // Final review Fix 3: seeded disabled so it never trips the pack-size
    // gate (`validateChangeset` only enforces `pack-tiny`/`pack-small` on
    // ENABLED categories) — a single-word category would otherwise block
    // the first real editor publish after CP1.
    expect(cats[0]!.enabled).toBe(false);

    const wds = await db.select().from(words);
    expect(wds).toHaveLength(1);
    expect(wds[0]!.enabled).toBe(true);
    expect(wds[0]!.categoryId).toBe(cats[0]!.id);

    const rows = await db.select().from(publishes);
    expect(rows).toHaveLength(1);
    const parsed = JSON.parse(rows[0]!.payloadBody) as {
      contentVersion: number;
      categories: unknown[];
      words: unknown[];
    };
    expect(parsed.contentVersion).toBe(1);
    expect(parsed.categories).toHaveLength(1);
    expect(parsed.words).toHaveLength(1);
  });

  it('second run: no duplicate seed category/word rows, but a new publish version', async () => {
    const db = await createTestDb();

    const first = await seedPublish(db, { purge: async () => {} });
    expect(first.contentVersion).toBe(1);

    const second = await seedPublish(db, { purge: async () => {} });
    expect(second.contentVersion).toBe(2);
    expect(second.etag).not.toBe(first.etag);

    expect(await db.select().from(categories)).toHaveLength(1);
    expect(await db.select().from(words)).toHaveLength(1);
    expect(await db.select().from(publishes)).toHaveLength(2);
  });

  it('non-empty categories table: leaves existing content untouched, still publishes it', async () => {
    const db = await createTestDb();
    await db.insert(categories).values({
      id: 'sports',
      name: 'Sports',
      slug: 'sports',
      emoji: '⚽',
      color: '#FFB627',
      sortOrder: 0,
      enabled: true,
      locale: 'en',
    });
    await db.insert(words).values({
      id: 'sports-001',
      categoryId: 'sports',
      text: 'BASKETBALL',
      hint: 'Played with a hoop and an orange ball',
      difficulty: 'easy',
      enabled: true,
    });

    const result = await seedPublish(db, { purge: async () => {} });

    expect(result.contentVersion).toBe(1);
    const cats = await db.select().from(categories);
    expect(cats).toHaveLength(1);
    expect(cats[0]!.id).toBe('sports');
  });
});
