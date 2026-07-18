import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { contrastRatio, tokens } from '@wordfall/design-tokens';
import { CANARY_CATEGORY_ID, CANARY_WORD_ID, createHandler as createPublishHandler } from '../app/api/canary/publish/route';
import { createHandler as createRollbackHandler } from '../app/api/canary/rollback/route';
import { categories, changesets, publishes, words } from '../drizzle/schema';
import { CANARY_AUTHOR } from '../src/server/canary-auth';
import type { Db } from '../src/server/db';
import { publishChangeset } from '../src/server/publish';
import type { Session } from '../src/server/session';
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

/** A real editor publish (not the canary's) — simulates a concurrent publish landing after the canary's own. */
async function publishAsEditor(db: Db, now: () => Date): Promise<number> {
  const [changeset] = await db.insert(changesets).values({ author: 'editor@example.com' }).returning();
  if (!changeset) throw new Error('publishAsEditor: changesets insert returned no row');
  const session: Session = { userId: 'user-1', email: 'publisher@example.com', role: 'publisher', sso: true };
  const result = await publishChangeset(db, session, changeset.id, { purge: async () => {}, now });
  return result.contentVersion;
}

function publishRequest(headers: Record<string, string> = {}): Request {
  return new Request('https://example.com/api/canary/publish', { method: 'POST', headers });
}

/** `body: undefined` sends no request body at all (for the 401/400-missing-body cases). */
function rollbackRequest(body: unknown, headers: Record<string, string> = {}): Request {
  const init: RequestInit = { method: 'POST', headers };
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json', ...headers };
    init.body = JSON.stringify(body);
  }
  return new Request('https://example.com/api/canary/rollback', init);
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

    const rollbackWrongToken = await rollbackHandler(
      rollbackRequest(undefined, { Authorization: 'Bearer nope' }),
    );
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

  it('seeded canary category color passes the contrast gate against Night (final review Fix 1: validateChangeset blocks every effective category regardless of enabled, so a gate-failing system row would block all editor publishes)', async () => {
    const db = await createTestDb();
    const { purge } = makePurge();
    const handler = createPublishHandler(db, TOKEN, purge);

    await handler(publishRequest({ Authorization: `Bearer ${TOKEN}` }));

    const [canaryCategory] = await db.select().from(categories).where(eq(categories.id, CANARY_CATEGORY_ID));
    expect(canaryCategory).toBeDefined();
    expect(contrastRatio(canaryCategory!.color, tokens.color.night)).toBeGreaterThanOrEqual(4.5);
  });

  it('heals an already-seeded canary category row still carrying the old failing #000000 color', async () => {
    const db = await createTestDb();
    // Simulate a DB seeded by a prior deploy before the color fix landed.
    await db.insert(categories).values({
      id: CANARY_CATEGORY_ID,
      name: 'Canary',
      slug: 'canary',
      emoji: '🐤',
      color: '#000000',
      sortOrder: -1,
      enabled: false,
      locale: 'en',
    });

    const { purge } = makePurge();
    const handler = createPublishHandler(db, TOKEN, purge);
    const response = await handler(publishRequest({ Authorization: `Bearer ${TOKEN}` }));
    expect(response.status).toBe(200);

    const [canaryCategory] = await db.select().from(categories).where(eq(categories.id, CANARY_CATEGORY_ID));
    expect(canaryCategory).toBeDefined();
    expect(canaryCategory!.color).not.toBe('#000000');
    expect(contrastRatio(canaryCategory!.color, tokens.color.night)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('POST /api/canary/rollback', () => {
  it('rolls back and republishes previous content as N+1 when ifLatestIs matches the current latest publish', async () => {
    const db = await createTestDb();
    const { purge } = makePurge();
    const publishHandler = createPublishHandler(db, TOKEN, purge);
    const rollbackHandler = createRollbackHandler(db, TOKEN, purge);

    await publishHandler(publishRequest({ Authorization: `Bearer ${TOKEN}` }));
    await publishHandler(publishRequest({ Authorization: `Bearer ${TOKEN}` }));
    expect(await db.select().from(publishes)).toHaveLength(2);

    const [v1] = await db.select().from(publishes).where(eq(publishes.contentVersion, 1));
    expect(v1).toBeDefined();

    const rollback = await rollbackHandler(
      rollbackRequest({ ifLatestIs: 2 }, { Authorization: `Bearer ${TOKEN}` }),
    );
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

  it('conditional rollback: a real publish landing after the canary\'s own → skipped, publishes table unchanged', async () => {
    const db = await createTestDb();
    const { purge } = makePurge();
    const publishHandler = createPublishHandler(db, TOKEN, purge);
    const rollbackHandler = createRollbackHandler(db, TOKEN, purge);

    const canaryPublish = await publishHandler(publishRequest({ Authorization: `Bearer ${TOKEN}` }));
    const { contentVersion: vN } = (await canaryPublish.json()) as { contentVersion: number };
    expect(vN).toBe(1);

    // A real editor publish lands after the canary's own publish — this is
    // now latest, not the canary's vN.
    const vNPlus1 = await publishAsEditor(db, () => new Date('2026-07-18T11:00:00.000Z'));
    expect(vNPlus1).toBe(vN + 1);

    const beforeRows = await db.select().from(publishes);
    expect(beforeRows).toHaveLength(2);

    const rollback = await rollbackHandler(
      rollbackRequest({ ifLatestIs: vN }, { Authorization: `Bearer ${TOKEN}` }),
    );
    expect(rollback.status).toBe(200);
    const rollbackBody: unknown = await rollback.json();
    expect(rollbackBody).toEqual({ skipped: true });

    // Nothing changed: no new row, the editor's vNPlus1 is still latest.
    const afterRows = await db.select().from(publishes);
    expect(afterRows).toHaveLength(2);
    expect(afterRows.map((r) => r.contentVersion).sort()).toEqual(
      beforeRows.map((r) => r.contentVersion).sort(),
    );
  });

  it('rejects a missing/invalid body with 400, and still 409s when ifLatestIs matches but fewer than 2 publishes exist', async () => {
    const db = await createTestDb();
    const { purge } = makePurge();
    const publishHandler = createPublishHandler(db, TOKEN, purge);
    const rollbackHandler = createRollbackHandler(db, TOKEN, purge);

    const noBody = await rollbackHandler(rollbackRequest(undefined, { Authorization: `Bearer ${TOKEN}` }));
    expect(noBody.status).toBe(400);

    const wrongType = await rollbackHandler(
      rollbackRequest({ ifLatestIs: 'not-a-number' }, { Authorization: `Bearer ${TOKEN}` }),
    );
    expect(wrongType.status).toBe(400);

    const missingField = await rollbackHandler(rollbackRequest({}, { Authorization: `Bearer ${TOKEN}` }));
    expect(missingField.status).toBe(400);

    expect(await db.select().from(publishes)).toHaveLength(0);

    const publishResponse = await publishHandler(publishRequest({ Authorization: `Bearer ${TOKEN}` }));
    const { contentVersion } = (await publishResponse.json()) as { contentVersion: number };
    expect(contentVersion).toBe(1);

    // ifLatestIs matches the (only) latest publish, but there's nothing before it.
    const tooFew = await rollbackHandler(
      rollbackRequest({ ifLatestIs: 1 }, { Authorization: `Bearer ${TOKEN}` }),
    );
    expect(tooFew.status).toBe(409);
    expect(await db.select().from(publishes)).toHaveLength(1);
  });
});
