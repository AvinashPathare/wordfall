import { describe, it, expect, beforeEach } from 'vitest';
import { indexedDB } from 'fake-indexeddb';
import { createStore } from 'idb-keyval';
import { MemoryKeyValue, type KeyValue } from '../src/key-value';
import { IdbKeyValue } from '../src/idb-key-value';
import { MmkvKeyValue } from '../src/mmkv-key-value';
import type { MmkvLike } from '../src/mmkv-snapshot-store';
import { KeyValueStatsStore, type StatsStore } from '../src/stats-store';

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
  ['IdbKeyValue', () => new IdbKeyValue(createStore(`stats-store-test-${idbDbCounter++}`, 'kv'))],
  ['MmkvKeyValue', () => new MmkvKeyValue(createInMemoryMmkv())],
];

const ZERO_STATS = { played: 0, won: 0, streak: 0, bestStreak: 0 };

describe.each(backends)('KeyValueStatsStore over %s', (_label, createBackend) => {
  let store: StatsStore;

  beforeEach(() => {
    store = new KeyValueStatsStore(createBackend());
  });

  it('get on a category with no recorded rounds returns zeroed stats', async () => {
    await expect(store.get('cat-a')).resolves.toEqual(ZERO_STATS);
  });

  it('a win increments played, won, streak, and bestStreak', async () => {
    await store.record('cat-a', true);

    await expect(store.get('cat-a')).resolves.toEqual({ played: 1, won: 1, streak: 1, bestStreak: 1 });
  });

  it('a loss increments played but zeroes the streak, leaving won/bestStreak unchanged', async () => {
    await store.record('cat-a', true);
    await store.record('cat-a', false);

    await expect(store.get('cat-a')).resolves.toEqual({ played: 2, won: 1, streak: 0, bestStreak: 1 });
  });

  it('bestStreak is a high-water mark that survives a later loss (F-SET-02)', async () => {
    await store.record('cat-a', true);
    await store.record('cat-a', true);
    await store.record('cat-a', true);
    await store.record('cat-a', false);
    await store.record('cat-a', true);

    await expect(store.get('cat-a')).resolves.toEqual({ played: 5, won: 4, streak: 1, bestStreak: 3 });
  });

  it('resetAll clears every recorded category back to zero (F-SET-03)', async () => {
    await store.record('cat-a', true);
    await store.record('cat-a', true);
    await store.record('cat-b', false);

    await store.resetAll();

    await expect(store.get('cat-a')).resolves.toEqual(ZERO_STATS);
    await expect(store.get('cat-b')).resolves.toEqual(ZERO_STATS);
  });

  it('recording after resetAll starts a fresh count', async () => {
    await store.record('cat-a', true);
    await store.resetAll();
    await store.record('cat-a', false);

    await expect(store.get('cat-a')).resolves.toEqual({ played: 1, won: 0, streak: 0, bestStreak: 0 });
  });

  it('stats are isolated per category', async () => {
    await store.record('cat-a', true);
    await store.record('cat-a', true);
    await store.record('cat-b', false);

    await expect(store.get('cat-a')).resolves.toEqual({ played: 2, won: 2, streak: 2, bestStreak: 2 });
    await expect(store.get('cat-b')).resolves.toEqual({ played: 1, won: 0, streak: 0, bestStreak: 0 });
  });
});
