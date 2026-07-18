import { describe, expect, it } from 'vitest';
import { buildDefaultDb, createHandler } from '../app/v1/content/route';
import { categories, changesets, publishes, words } from '../drizzle/schema';
import type { Db } from '../src/server/db';
import { publishChangeset } from '../src/server/publish';
import type { Session } from '../src/server/session';
import { createTestDb } from './helpers/pglite';

function makeSession(): Session {
  return { userId: 'user-1', email: 'publisher@example.com', role: 'publisher', sso: true };
}

async function seedContent(db: Db): Promise<void> {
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

async function publishOnce(db: Db, now: () => Date): Promise<void> {
  await seedContent(db);
  const [changeset] = await db.insert(changesets).values({ author: 'editor@example.com' }).returning();
  if (!changeset) throw new Error('publishOnce: changesets insert returned no row');
  await publishChangeset(db, makeSession(), changeset.id, {
    purge: async () => {},
    now,
  });
}

async function publishAgain(db: Db, now: () => Date): Promise<void> {
  const [changeset] = await db.insert(changesets).values({ author: 'editor@example.com' }).returning();
  if (!changeset) throw new Error('publishAgain: changesets insert returned no row');
  await publishChangeset(db, makeSession(), changeset.id, {
    purge: async () => {},
    now,
  });
}

describe('GET /v1/content', () => {
  it('200: body is the stored payload_body byte-for-byte; ETag v<N>-<sha8>; Cache-Control public, max-age=300', async () => {
    const db = await createTestDb();
    await publishOnce(db, () => new Date('2026-07-18T10:00:00.000Z'));
    const GET = createHandler(db);

    const response = await GET(new Request('https://example.com/v1/content'));

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/json');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=300');
    expect(response.headers.get('ETag')).toMatch(/^"v\d+-[0-9a-f]{8}"$/);

    const bodyText = await response.text();
    const rows = await db.select().from(publishes);
    expect(rows).toHaveLength(1);
    expect(bodyText).toBe(rows[0]!.payloadBody);
    expect(response.headers.get('ETag')).toBe(`"v${rows[0]!.contentVersion}-${rows[0]!.payloadSha.slice(0, 8)}"`);
  });

  it('304 on matching If-None-Match with empty body and same ETag', async () => {
    const db = await createTestDb();
    await publishOnce(db, () => new Date('2026-07-18T10:00:00.000Z'));
    const GET = createHandler(db);

    const first = await GET(new Request('https://example.com/v1/content'));
    const etag = first.headers.get('ETag');
    expect(etag).not.toBeNull();

    const second = await GET(
      new Request('https://example.com/v1/content', { headers: { 'If-None-Match': etag! } }),
    );

    expect(second.status).toBe(304);
    expect(second.headers.get('ETag')).toBe(etag);
    expect(await second.text()).toBe('');
  });

  it('200 with new ETag after a second publish (etag changes ⇒ CDN busts)', async () => {
    const db = await createTestDb();
    await publishOnce(db, () => new Date('2026-07-18T10:00:00.000Z'));
    const GET = createHandler(db);

    const first = await GET(new Request('https://example.com/v1/content'));
    const etag1 = first.headers.get('ETag');

    await publishAgain(db, () => new Date('2026-07-18T11:00:00.000Z'));

    const second = await GET(new Request('https://example.com/v1/content'));
    expect(second.status).toBe(200);
    expect(second.headers.get('ETag')).not.toBe(etag1);
    expect(second.headers.get('ETag')).toMatch(/^"v2-[0-9a-f]{8}"$/);

    // The old ETag no longer matches the new content, so replaying it must
    // NOT 304 — proves 304 checks against the current row, not a cached value.
    const staleCheck = await GET(
      new Request('https://example.com/v1/content', { headers: { 'If-None-Match': etag1! } }),
    );
    expect(staleCheck.status).toBe(200);
  });

  it('404 JSON when nothing has been published', async () => {
    const db = await createTestDb();
    const GET = createHandler(db);

    const response = await GET(new Request('https://example.com/v1/content'));

    expect(response.status).toBe(404);
    expect(response.headers.get('Content-Type')).toMatch(/^application\/json/);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: expect.any(String) });
  });

  it('buildDefaultDb throws a named error when DATABASE_URL is not set, instead of silently returning an unusable Db', () => {
    const original = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      expect(() => buildDefaultDb()).toThrow('DATABASE_URL is not set');
    } finally {
      if (original === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = original;
    }
  });
});
