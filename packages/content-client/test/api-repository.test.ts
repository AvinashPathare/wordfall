import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { parseSnapshot, type ContentSnapshot } from '@wordfall/content-schema';
import { MemorySnapshotStore, type SnapshotStore } from '../src/snapshot-store';
import { ApiContentRepository, type FetchResponseLike } from '../src/api-repository';

// Same fixture-off-disk pattern as seed-repository.test.ts: content-schema's
// public API only exports "." (see its package.json), so these fixtures are
// read straight off disk rather than growing that package's exports surface.
const fixtureDir = path.join(__dirname, '..', '..', 'content-schema', 'fixtures');
const BASE_URL = 'https://content.example.com';

/** Loads and parses the canonical v42 fixture; throws if it ever stops validating. */
function loadValidSnapshot(): ContentSnapshot {
  const raw = JSON.parse(readFileSync(path.join(fixtureDir, 'valid.json'), 'utf8'));
  const parsed = parseSnapshot(raw);
  if (!parsed) {
    throw new Error('content-schema fixtures/valid.json failed to parse against parseSnapshot');
  }
  return parsed;
}

const rawTruncatedText = readFileSync(path.join(fixtureDir, 'malformed', 'truncated.json'), 'utf8');
const rawMissingFieldsText = readFileSync(path.join(fixtureDir, 'malformed', 'missing-fields.json'), 'utf8');

// Deep clone via JSON round-trip so per-test mutations never leak across tests.
function clone(snapshot: ContentSnapshot): ContentSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as ContentSnapshot;
}

/** A v43 snapshot derived from the v42 fixture by bumping only the version number. */
function nextVersionSnapshotText(): string {
  const next = clone(loadValidSnapshot());
  next.contentVersion = 43;
  return JSON.stringify(next);
}

function fakeResponse(overrides: Partial<FetchResponseLike> & { status: number }): FetchResponseLike {
  return {
    ok: overrides.status >= 200 && overrides.status < 300,
    headers: { get: () => null },
    text: async () => {
      throw new Error('unexpected text() call on a response the test did not configure a body for');
    },
    ...overrides,
  };
}

function jsonResponse(status: number, body: string, etag?: string): FetchResponseLike {
  return fakeResponse({
    status,
    headers: { get: (name) => (name === 'ETag' && etag !== undefined ? etag : null) },
    text: async () => body,
  });
}

describe('ApiContentRepository', () => {
  it('200 → validates, persists atomically, returns updated with versions', async () => {
    const seed = loadValidSnapshot(); // v42
    const store = new MemorySnapshotStore();
    const writeSpy = vi.spyOn(store, 'write');
    const v43Text = nextVersionSnapshotText();
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(200, v43Text, '"v43-abc12345"'));
    const repo = new ApiContentRepository(BASE_URL, fetchFn, store, seed);

    const result = await repo.sync();

    expect(result).toEqual({ result: 'updated', fromVersion: 42, toVersion: 43, latencyMs: expect.any(Number) });
    expect(writeSpy).toHaveBeenCalledTimes(1);
    const [writtenEtag, writtenSnapshot] = writeSpy.mock.calls[0]!;
    expect(writtenEtag).toBe('"v43-abc12345"');
    expect(writtenSnapshot).toEqual(parseSnapshot(JSON.parse(v43Text)));
    // First-ever sync: nothing was persisted, so no If-None-Match should have
    // been sent at all.
    const [, requestInit] = fetchFn.mock.calls[0]!;
    expect(requestInit.headers).not.toHaveProperty('If-None-Match');
    // The store now reflects the new snapshot too (not just in-memory).
    await expect(store.read()).resolves.toEqual({
      etag: '"v43-abc12345"',
      snapshot: parseSnapshot(JSON.parse(v43Text)),
    });
  });

  it('304 → keeps persisted snapshot, result not-modified', async () => {
    const seed = loadValidSnapshot();
    const store = new MemorySnapshotStore();
    await store.write('"v42-seedtag12"', seed);
    const writeSpy = vi.spyOn(store, 'write');
    const fetchFn = vi.fn().mockResolvedValue(fakeResponse({ status: 304 }));
    const repo = new ApiContentRepository(BASE_URL, fetchFn, store, seed);

    const result = await repo.sync();

    expect(result).toEqual({ result: 'not-modified', latencyMs: expect.any(Number) });
    expect(writeSpy).not.toHaveBeenCalled();
    await expect(repo.getSnapshot()).resolves.toEqual(seed);
    await expect(store.read()).resolves.toEqual({ etag: '"v42-seedtag12"', snapshot: seed });
  });

  it('schema-invalid 200 → discarded, previous snapshot retained, result failed/schema', async () => {
    const seed = loadValidSnapshot();
    const store = new MemorySnapshotStore();
    await store.write('"v42-seedtag12"', seed);
    const writeSpy = vi.spyOn(store, 'write');
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(200, rawMissingFieldsText, '"vBAD-00000000"'));
    const repo = new ApiContentRepository(BASE_URL, fetchFn, store, seed);

    const result = await repo.sync();

    expect(result).toEqual({ result: 'failed', reason: 'schema', latencyMs: expect.any(Number) });
    expect(writeSpy).not.toHaveBeenCalled();
    await expect(repo.getSnapshot()).resolves.toEqual(seed);
    await expect(store.read()).resolves.toEqual({ etag: '"v42-seedtag12"', snapshot: seed });
  });

  it('truncated body / network throw → failed/network, never rejects', async () => {
    const seed = loadValidSnapshot();

    // Sub-case 1: the body can't even be parsed as JSON (truncated/garbage).
    const storeA = new MemorySnapshotStore();
    const fetchFnA = vi.fn().mockResolvedValue(jsonResponse(200, rawTruncatedText, '"vBAD-00000000"'));
    const repoA = new ApiContentRepository(BASE_URL, fetchFnA, storeA, seed);

    await expect(repoA.sync()).resolves.toEqual({
      result: 'failed',
      reason: 'network',
      latencyMs: expect.any(Number),
    });

    // Sub-case 2: fetch itself throws (offline / DNS failure / etc).
    const storeB = new MemorySnapshotStore();
    const fetchFnB = vi.fn().mockRejectedValue(new TypeError('network request failed'));
    const repoB = new ApiContentRepository(BASE_URL, fetchFnB, storeB, seed);

    await expect(repoB.sync()).resolves.toEqual({
      result: 'failed',
      reason: 'network',
      latencyMs: expect.any(Number),
    });
  });

  it('http 500 → failed/http, never rejects', async () => {
    const seed = loadValidSnapshot();
    const store = new MemorySnapshotStore();
    const fetchFn = vi.fn().mockResolvedValue(fakeResponse({ status: 500 }));
    const repo = new ApiContentRepository(BASE_URL, fetchFn, store, seed);

    await expect(repo.sync()).resolves.toEqual({ result: 'failed', reason: 'http', latencyMs: expect.any(Number) });
  });

  it('reads fall back: persisted → seed (first-ever offline launch)', async () => {
    const seed = loadValidSnapshot();
    const store = new MemorySnapshotStore(); // nothing ever persisted
    // sync() is never called in this test; fetchFn throwing just documents
    // that reads must not depend on the network at all.
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('offline'));
    const repo = new ApiContentRepository(BASE_URL, fetchFn, store, seed);

    const categories = await repo.getCategories();

    // Every category in the fixture is enabled and has at least one enabled
    // word (see seed-repository.test.ts for the filtering-logic itself, which
    // this repository shares via content-filters.ts) — so a successful
    // fallback to the seed serves all of them, in `order`.
    expect(categories.map((category) => category.id)).toEqual(
      [...seed.categories].sort((a, b) => a.order - b.order).map((category) => category.id)
    );
    expect(fetchFn).not.toHaveBeenCalled();
    // getSnapshot() falls back the same way.
    await expect(repo.getSnapshot()).resolves.toEqual(seed);
  });

  it('a persisted store whose read() rejects (corrupt JSON) falls back to the seed', async () => {
    const seed = loadValidSnapshot();
    const corruptStore: SnapshotStore = {
      read: vi.fn().mockRejectedValue(new SyntaxError('Unexpected end of JSON input')),
      write: vi.fn().mockResolvedValue(undefined),
    };
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('offline'));
    const repo = new ApiContentRepository(BASE_URL, fetchFn, corruptStore, seed);

    await expect(repo.getSnapshot()).resolves.toEqual(seed);
  });

  it('mid-sync reads still serve the old snapshot (atomicity)', async () => {
    const seed = loadValidSnapshot(); // v42
    const store = new MemorySnapshotStore();
    const v43Text = nextVersionSnapshotText();
    let resolveFetch!: (response: FetchResponseLike) => void;
    const fetchFn = vi.fn().mockReturnValue(
      new Promise<FetchResponseLike>((resolve) => {
        resolveFetch = resolve;
      })
    );
    const repo = new ApiContentRepository(BASE_URL, fetchFn, store, seed);

    const syncPromise = repo.sync();
    // The fetch above hasn't resolved yet — a read right now must still see
    // the pre-sync snapshot, not a torn/partial one.
    const midSnapshot = await repo.getSnapshot();
    expect(midSnapshot.contentVersion).toBe(42);

    resolveFetch(jsonResponse(200, v43Text, '"v43-abc12345"'));
    const result = await syncPromise;

    expect(result).toEqual({ result: 'updated', fromVersion: 42, toVersion: 43, latencyMs: expect.any(Number) });
    const afterSnapshot = await repo.getSnapshot();
    expect(afterSnapshot.contentVersion).toBe(43);
  });

  it('sends If-None-Match with the stored etag', async () => {
    const seed = loadValidSnapshot();
    const store = new MemorySnapshotStore();
    await store.write('"v42-seedtag12"', seed);
    const fetchFn = vi.fn().mockResolvedValue(fakeResponse({ status: 304 }));
    const repo = new ApiContentRepository(BASE_URL, fetchFn, store, seed);

    await repo.sync();

    expect(fetchFn).toHaveBeenCalledWith(`${BASE_URL}/v1/content`, {
      headers: { 'If-None-Match': '"v42-seedtag12"' },
    });
  });

  it('a response with no ETag header is still applied, stored as an empty-string etag', async () => {
    const seed = loadValidSnapshot();
    const store = new MemorySnapshotStore();
    const v43Text = nextVersionSnapshotText();
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(200, v43Text, undefined));
    const repo = new ApiContentRepository(BASE_URL, fetchFn, store, seed);

    const result = await repo.sync();

    expect(result).toEqual({ result: 'updated', fromVersion: 42, toVersion: 43, latencyMs: expect.any(Number) });
    await expect(store.read()).resolves.toEqual({ etag: '', snapshot: parseSnapshot(JSON.parse(v43Text)) });
  });

  it('invokes fetchFn without an object receiver (a real fetch brand-checks `this` and throws "Illegal invocation" if called as a method)', async () => {
    const seed = loadValidSnapshot();
    const store = new MemorySnapshotStore();
    // A "strict fetch" fake: throws exactly the way a real browser fetch
    // would if invoked as `someObject.fetchFn(...)` (this bound to something
    // other than undefined) instead of a detached function call.
    function strictFetchFn(this: unknown): Promise<FetchResponseLike> {
      if (this !== undefined) {
        throw new TypeError('Illegal invocation');
      }
      return Promise.resolve(fakeResponse({ status: 304 }));
    }
    const repo = new ApiContentRepository(BASE_URL, strictFetchFn, store, seed);

    const result = await repo.sync();

    expect(result).toEqual({ result: 'not-modified', latencyMs: expect.any(Number) });
  });

  it('store.write failure never rejects sync() and leaves the prior snapshot in place', async () => {
    const seed = loadValidSnapshot();
    const store = new MemorySnapshotStore();
    await store.write('"v42-seedtag12"', seed);
    vi.spyOn(store, 'write').mockRejectedValueOnce(new Error('disk full'));
    const v43Text = nextVersionSnapshotText();
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(200, v43Text, '"v43-abc12345"'));
    const repo = new ApiContentRepository(BASE_URL, fetchFn, store, seed);

    const result = await repo.sync();

    expect(result).toEqual({ result: 'failed', reason: 'network', latencyMs: expect.any(Number) });
    await expect(repo.getSnapshot()).resolves.toEqual(seed);
  });
});
