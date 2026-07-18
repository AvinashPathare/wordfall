import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { CANARY_AUTHOR, CANARY_CATEGORY_ID, CANARY_WORD_ID, createHandler as createPublishHandler } from '../app/api/canary/publish/route';
import { createHandler as createRollbackHandler } from '../app/api/canary/rollback/route';
import { categories, changesets, publishes, words } from '../drizzle/schema';
import type { Db } from '../src/server/db';
import { createTestDb } from './helpers/pglite';

const TOKEN = 'test-canary-token';

function makePurge(): { purge: (path: string) => Promise<void>; purged: string[] } {
  const purged: string[] = [];
  return {
    purge: async (path: string) => {
      purged.push(path);
    },
    purged,
  };
}

/** Unrelated, pre-existing editor-authored content — proves the canary route never touches it. */
async function seedUnrelatedContent(db: Db): Promise<void> {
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

function publishRequest(headers: Record<string, string> = {}): Request {
  return new Request('https://example.com/api/canary/publish', { method: 'POST', headers });
}

function rollbackRequest(headers: Record<string, string> = {}): Request {
  return new Request('https://example.com/api/canary/rollback', { method: 'POST', headers });
}

describe('canary routes: auth', () => {
  it('rejects missing/wrong bearer token with 401 and does nothing', async () => {
    const db = await createTestDb();
    const { purge } = makePurge();
    const publishHandler = createPublishHandler(db, TOKEN, purge);
    const rollbackHandler = createRollbackHandler(db, TOKEN, purge);

    const missingHeader = await publishHandler(publishRequest());
    expect(missingHeader.status).toBe(401);

    const wrongToken = await publishHandler(publishRequest({ Authorization: 'Bearer wrong-token' }));
    expect(wrongToken.status).toBe(401);

    const malformedHeader = await publishHandler(publishRequest({ Authorization: TOKEN }));
    expect(malformedHeader.status).toBe(401);

    const rollbackWrongToken = await rollbackHandler(rollbackRequest({ Authorization: 'Bearer nope' }));
    expect(rollbackWrongToken.status).toBe(401);

    expect(await db.select().from(categories)).toHaveLength(0);
    expect(await db.select().from(words)).toHaveLength(0);
    expect(await db.select().from(changesets)).toHaveLength(0);
    expect(await db.select().from(publishes)).toHaveLength(0);
  });
});

describe('POST /api/canary/publish', () => {
  it('publish route bumps only the canary word hint and returns new contentVersion', async () => {
    const db = await createTestDb();
    await seedUnrelatedContent(db);
    const { purge, purged } = makePurge();
    const handler = createPublishHandler(db, TOKEN, purge);

    const first = await handler(publishRequest({ Authorization: `Bearer ${TOKEN}` }));
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { contentVersion: number };
    expect(firstBody.contentVersion).toBe(1);
    expect(purged).toEqual(['/v1/content']);

    const [canaryCategory] = await db.select().from(categories).where(eq(categories.id, CANARY_CATEGORY_ID));
    expect(canaryCategory).toBeDefined();
    expect(canaryCategory!.enabled).toBe(false);

    const [canaryWord] = await db.select().from(words).where(eq(words.id, CANARY_WORD_ID));
    expect(canaryWord).toBeDefined();
    expect(canaryWord!.enabled).toBe(false);
    expect(canaryWord!.hint).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const firstHint = canaryWord!.hint;

    const [dogWord] = await db.select().from(words).where(eq(words.id, 'dog'));
    expect(dogWord?.hint).toBe('A loyal pet');

    // Second call: idempotent seed-on-first-use (no duplicate category/word/
    // changeset rows), hint bumped again, contentVersion increments.
    const second = await handler(publishRequest({ Authorization: `Bearer ${TOKEN}` }));
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as { contentVersion: number };
    expect(secondBody.contentVersion).toBe(2);

    expect(await db.select().from(categories).where(eq(categories.id, CANARY_CATEGORY_ID))).toHaveLength(1);
    expect(await db.select().from(words).where(eq(words.id, CANARY_WORD_ID))).toHaveLength(1);
    expect(await db.select().from(changesets).where(eq(changesets.author, CANARY_AUTHOR))).toHaveLength(1);

    const [canaryWordAfter] = await db.select().from(words).where(eq(words.id, CANARY_WORD_ID));
    expect(canaryWordAfter!.hint).not.toBe(firstHint);

    const [dogWordAfter] = await db.select().from(words).where(eq(words.id, 'dog'));
    expect(dogWordAfter?.hint).toBe('A loyal pet');

    expect(await db.select().from(publishes)).toHaveLength(2);
  });
});

describe('POST /api/canary/rollback', () => {
  it('rollback route republishes previous content as N+1', async () => {
    const db = await createTestDb();
    const { purge } = makePurge();
    const publishHandler = createPublishHandler(db, TOKEN, purge);
    const rollbackHandler = createRollbackHandler(db, TOKEN, purge);

    await publishHandler(publishRequest({ Authorization: `Bearer ${TOKEN}` }));
    expect(await db.select().from(publishes)).toHaveLength(1);

    // Fewer than 2 publishes exist yet → 409, nothing rolled back.
    const tooFew = await rollbackHandler(rollbackRequest({ Authorization: `Bearer ${TOKEN}` }));
    expect(tooFew.status).toBe(409);
    expect(await db.select().from(publishes)).toHaveLength(1);

    await publishHandler(publishRequest({ Authorization: `Bearer ${TOKEN}` }));
    expect(await db.select().from(publishes)).toHaveLength(2);

    const [v1] = await db.select().from(publishes).where(eq(publishes.contentVersion, 1));
    expect(v1).toBeDefined();

    const rollback = await rollbackHandler(rollbackRequest({ Authorization: `Bearer ${TOKEN}` }));
    expect(rollback.status).toBe(200);
    const rollbackBody = (await rollback.json()) as { contentVersion: number };
    expect(rollbackBody.contentVersion).toBe(3);

    const rows = await db.select().from(publishes);
    expect(rows).toHaveLength(3);
    const [v3] = await db.select().from(publishes).where(eq(publishes.contentVersion, 3));
    expect(v3).toBeDefined();

    const v1Payload = v1!.payload as Record<string, unknown>;
    const v3Payload = v3!.payload as Record<string, unknown>;
    // Re-stamped from v1: identical content, only contentVersion/publishedAt differ.
    expect(v3Payload).toEqual({ ...v1Payload, contentVersion: 3, publishedAt: v3Payload.publishedAt });
    expect(v3Payload.publishedAt).not.toBe(v1Payload.publishedAt);
  });
});
