import { describe, it, expect, beforeEach } from 'vitest';
import { indexedDB } from 'fake-indexeddb';
import { createStore } from 'idb-keyval';
import { parseSnapshot, type ContentSnapshot } from '@wordfall/content-schema';
import { MemorySnapshotStore, type SnapshotStore } from '../src/snapshot-store';
import { IdbSnapshotStore } from '../src/idb-snapshot-store';
import { MmkvSnapshotStore, type MmkvLike } from '../src/mmkv-snapshot-store';

// idb-keyval's `createStore` reaches for the global `indexedDB` the moment it's
// called, so the fake backend has to be installed before any store is created.
globalThis.indexedDB = indexedDB;

/** Builds a small, schema-valid ContentSnapshot for round-trip fixtures. */
function buildSnapshot(contentVersion: number): ContentSnapshot {
  const raw = {
    schemaVersion: '1.0',
    contentVersion,
    publishedAt: '2026-01-01T00:00Z',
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
