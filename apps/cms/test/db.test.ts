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

  it('publishes.contentVersion is a plain integer PK with no default: an explicit value round-trips', async () => {
    // (E0) `contentVersion` used to be a `serial` PK. `publishChangeset` and
    // `rollbackTo` have always allocated it explicitly (see their comments:
    // Postgres sequences are not transactional, so a serial default can
    // silently desync from the version already embedded in the materialized
    // body/sha). Nothing in this codebase relies on the serial default
    // anymore, and leaving it in place was a documented trap for future
    // code — this test now documents (and enforces) the real invariant:
    // contentVersion is always allocated by the application, never the DB.
    const db = await createTestDb();

    const [row] = await db
      .insert(publishes)
      .values({
        contentVersion: 7,
        payload: { schemaVersion: '1.1' },
        payloadBody: '{"schemaVersion":"1.1"}',
        payloadSha: 'sha-1',
        publishedBy: 'admin@example.com',
      })
      .returning();

    expect(row?.contentVersion).toBe(7);
  });

  it('rejects an insert into publishes that omits contentVersion (no default to fall back to)', async () => {
    const db = await createTestDb();

    let caught: unknown;
    try {
      // @ts-expect-error contentVersion intentionally omitted to prove no default exists
      await db.insert(publishes).values({
        payload: { schemaVersion: '1.1' },
        payloadBody: '{"schemaVersion":"1.1"}',
        payloadSha: 'sha-1',
        publishedBy: 'admin@example.com',
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    const pgError = (caught as { cause?: unknown }).cause;
    expect(pgError).toMatchObject({
      code: '23502', // not_null_violation
      column: 'content_version',
    });
  });

  it('rejects a word whose categoryId has no category row', async () => {
    const db = await createTestDb();

    let caught: unknown;
    try {
      await db.insert(words).values({
        id: 'orphan',
        categoryId: 'does-not-exist',
        text: 'ORPHAN',
        hint: '',
        difficulty: 'easy',
        enabled: true,
      });
    } catch (error) {
      caught = error;
    }

    // drizzle wraps the driver error in a `DrizzleQueryError` whose
    // `.message` is just "Failed query: ...", so a bare `.toThrow()` would
    // also pass for an unrelated failure (wrong column, type mismatch,
    // etc). PGlite surfaces the real Postgres error under `.cause`; assert
    // the specific foreign_key_violation code (and the exact constraint)
    // there so this test only passes for the FK violation it names.
    expect(caught).toBeInstanceOf(Error);
    const pgError = (caught as { cause?: unknown }).cause;
    expect(pgError).toMatchObject({
      code: '23503', // foreign_key_violation
      constraint: 'words_category_id_categories_id_fk',
    });
  });
});
