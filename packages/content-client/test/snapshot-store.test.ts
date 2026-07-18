import { describe, it, expect, beforeEach } from 'vitest';
import { indexedDB } from 'fake-indexeddb';
import { createStore, set } from 'idb-keyval';
import { parseSnapshot, type ContentSnapshot } from '@wordfall/content-schema';
import { MemorySnapshotStore, type SnapshotStore } from '../src/snapshot-store';
import { IdbSnapshotStore } from '../src/idb-snapshot-store';
import { MmkvSnapshotStore, type MmkvLike } from '../src/mmkv-snapshot-store';
import { ApiContentRepository } from '../src/api-repository';
import { selectEnabledCategories } from '../src/content-filters';

// idb-keyval's `createStore` reaches for the global `indexedDB` the moment it's
// called, so the fake backend has to be installed before any store is created.
globalThis.indexedDB = indexedDB;

/** Builds a small, schema-valid ContentSnapshot for round-trip fixtures. */
function buildSnapshot(contentVersion: number): ContentSnapshot {
  const raw = {
    schemaVersion: '1.0',
    contentVersion,
    publishedAt: '2026-01-01T00:00:00Z',
    config: { maxWrong: 6 },
    categories: [
      { id: 'cat-a', name: 'Category A', emoji: '🔵', color: '#123456', order: 1, enabled: true, locale: 'en' },
    ],
    words: [
      { id: 'word-a', categoryId: 'cat-a', text: 'SAMPLE WORD', hint: '', difficulty: 'easy', enabled: true },
    ],
  };
  const parsed = parseSnapshot(raw);
  if (!parsed) {
    throw new Error('test fixture failed to parse against the content schema');
  }
  return parsed;
}

/** Minimal in-memory fake of the react-native-mmkv surface MmkvSnapshotStore needs. */
function createInMemoryMmkv(): MmkvLike {
  const entries = new Map<string, string>();
  return {
    getString: (key) => entries.get(key),
    set: (key, value) => {
      entries.set(key, value);
    },
    delete: (key) => {
      entries.delete(key);
    },
  };
}

let idbDbCounter = 0;

const implementations: Array<[string, () => SnapshotStore]> = [
  ['MemorySnapshotStore', () => new MemorySnapshotStore()],
  // Each test gets its own IndexedDB database so runs never see another
  // test's state via the fake backend's shared global registry.
  ['IdbSnapshotStore', () => new IdbSnapshotStore(createStore(`snapshot-store-test-${idbDbCounter++}`, 'snapshot'))],
  ['MmkvSnapshotStore', () => new MmkvSnapshotStore(createInMemoryMmkv())],
];

describe.each(implementations)('%s', (_label, createSnapshotStore) => {
  let store: SnapshotStore;

  beforeEach(() => {
    store = createSnapshotStore();
  });

  it('read on an empty store resolves to null', async () => {
    await expect(store.read()).resolves.toBeNull();
  });

  it('write then read returns an identical snapshot and etag', async () => {
    const snapshot = buildSnapshot(42);

    await store.write('etag-1', snapshot);

    await expect(store.read()).resolves.toEqual({ etag: 'etag-1', snapshot });
  });

  it('a second write fully replaces the first (single-key atomic swap)', async () => {
    const first = buildSnapshot(1);
    const second = buildSnapshot(2);

    await store.write('etag-1', first);
    await store.write('etag-2', second);

    await expect(store.read()).resolves.toEqual({ etag: 'etag-2', snapshot: second });
  });
});

// The key both stores persist their single entry under (mirrors each
// module's private `ENTRY_KEY` constant) — used below to inject raw,
// corrupt-but-parseable JSON underneath the store's own read()/write() API,
// simulating storage that was tampered with or corrupted outside this store.
const RAW_ENTRY_KEY = 'snapshot';

const malformedPayloads: Array<[string, string]> = [
  ['a bare JSON string ("42")', JSON.stringify('42')],
  ['a JSON object with the wrong field types ({"etag":1})', JSON.stringify({ etag: 1 })],
  [
    'valid-shape JSON whose snapshot fails schema validation',
    JSON.stringify({ etag: 'e1', snapshot: { foo: 'bar' } }),
  ],
];

describe('reads never trust corrupt-but-parseable persisted JSON', () => {
  it.each(malformedPayloads)('IdbSnapshotStore.read() does not resolve with a malformed entry: %s', async (_label, raw) => {
    const idbStore = createStore(`snapshot-store-corrupt-${idbDbCounter++}`, 'snapshot');
    await set(RAW_ENTRY_KEY, raw, idbStore);
    const store = new IdbSnapshotStore(idbStore);

    await expect(store.read()).rejects.toThrow();
  });

  it.each(malformedPayloads)('MmkvSnapshotStore.read() does not resolve with a malformed entry: %s', async (_label, raw) => {
    const mmkv = createInMemoryMmkv();
    mmkv.set(RAW_ENTRY_KEY, raw);
    const store = new MmkvSnapshotStore(mmkv);

    await expect(store.read()).rejects.toThrow();
  });

  it('ApiContentRepository.getCategories() still resolves via seed fallback when the persisted entry is corrupt (integration)', async () => {
    const seed = buildSnapshot(1);
    const idbStore = createStore(`snapshot-store-corrupt-${idbDbCounter++}`, 'snapshot');
    await set(RAW_ENTRY_KEY, JSON.stringify({ etag: 'e1', snapshot: { foo: 'bar' } }), idbStore);
    const store = new IdbSnapshotStore(idbStore);
    const fetchFn = async () => {
      throw new TypeError('offline');
    };
    const repo = new ApiContentRepository('https://content.example.com', fetchFn, store, seed);

    await expect(repo.getCategories()).resolves.toEqual(selectEnabledCategories(seed));
  });
});
