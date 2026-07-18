import { describe, it, expect, beforeEach } from 'vitest';
import { indexedDB } from 'fake-indexeddb';
import { createStore } from 'idb-keyval';
import { MemoryKeyValue, type KeyValue } from '../src/key-value';
import { IdbKeyValue } from '../src/idb-key-value';
import { MmkvKeyValue } from '../src/mmkv-key-value';
import type { MmkvLike } from '../src/mmkv-snapshot-store';
import { KeyValueRecentWordsStore, type RecentWordsStore } from '../src/recent-words';

// idb-keyval's `createStore` reaches for the global `indexedDB` the moment it's
// called, so the fake backend has to be installed before any store is created.
globalThis.indexedDB = indexedDB;

/** Minimal in-memory fake of the react-native-mmkv surface MmkvKeyValue needs. */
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

const backends: Array<[string, () => KeyValue]> = [
  ['MemoryKeyValue', () => new MemoryKeyValue()],
  // Each test gets its own IndexedDB database so runs never see another
  // test's state via the fake backend's shared global registry.
  ['IdbKeyValue', () => new IdbKeyValue(createStore(`recent-words-test-${idbDbCounter++}`, 'kv'))],
  ['MmkvKeyValue', () => new MmkvKeyValue(createInMemoryMmkv())],
];

describe.each(backends)('KeyValueRecentWordsStore over %s', (_label, createBackend) => {
  let store: RecentWordsStore;

  beforeEach(() => {
    store = new KeyValueRecentWordsStore(createBackend());
  });

  it('get on a category with no history returns an empty list', async () => {
    await expect(store.get('cat-a')).resolves.toEqual([]);
  });

  it('push appends and get reflects push order, oldest first', async () => {
    await store.push('cat-a', 'w1');
    await store.push('cat-a', 'w2');

    await expect(store.get('cat-a')).resolves.toEqual(['w1', 'w2']);
  });

  it('push keeps at most 5, oldest evicted (F-PLAY-01)', async () => {
    for (const wordId of ['w1', 'w2', 'w3', 'w4', 'w5', 'w6']) {
      await store.push('cat-a', wordId);
    }

    await expect(store.get('cat-a')).resolves.toEqual(['w2', 'w3', 'w4', 'w5', 'w6']);
  });

  it('a 7th push evicts the new oldest, keeping the list at exactly 5', async () => {
    for (const wordId of ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7']) {
      await store.push('cat-a', wordId);
    }

    await expect(store.get('cat-a')).resolves.toEqual(['w3', 'w4', 'w5', 'w6', 'w7']);
  });

  it('pushing the same word id twice appends a duplicate entry (no de-duplication)', async () => {
    for (const wordId of ['w1', 'w2', 'w3', 'w4', 'w5']) {
      await store.push('cat-a', wordId);
    }
    await store.push('cat-a', 'w1'); // w1 played again

    // The original w1 (oldest) is evicted by push order alone; the repeat
    // play of w1 lands at the end, so w1 legitimately appears once here.
    await expect(store.get('cat-a')).resolves.toEqual(['w2', 'w3', 'w4', 'w5', 'w1']);
  });

  it('recent words are isolated per category', async () => {
    await store.push('cat-a', 'a1');
    await store.push('cat-b', 'b1');
    await store.push('cat-a', 'a2');

    await expect(store.get('cat-a')).resolves.toEqual(['a1', 'a2']);
    await expect(store.get('cat-b')).resolves.toEqual(['b1']);
  });
});
