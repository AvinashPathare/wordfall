import { describe, it, expect, beforeEach } from 'vitest';
import { indexedDB } from 'fake-indexeddb';
import { createStore } from 'idb-keyval';
import { MemoryKeyValue, type KeyValue } from '../src/key-value';
import { IdbKeyValue } from '../src/idb-key-value';
import { MmkvKeyValue } from '../src/mmkv-key-value';
import type { MmkvLike } from '../src/mmkv-snapshot-store';
import { KeyValueSettingsStore, type Settings, type SettingsStore } from '../src/settings-store';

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
  ['IdbKeyValue', () => new IdbKeyValue(createStore(`settings-store-test-${idbDbCounter++}`, 'kv'))],
  ['MmkvKeyValue', () => new MmkvKeyValue(createInMemoryMmkv())],
];

const DEFAULTS: Settings = { sound: true, haptics: true, reduceMotionOverride: false };
const SETTINGS_KEY = 'settings:v1';

describe.each(backends)('KeyValueSettingsStore over %s', (_label, createBackend) => {
  let kv: KeyValue;
  let store: SettingsStore;

  beforeEach(() => {
    kv = createBackend();
    store = new KeyValueSettingsStore(kv);
  });

  it('get on a fresh store returns the defaults', async () => {
    await expect(store.get()).resolves.toEqual(DEFAULTS);
  });

  it('set persists so a new store instance over the same kv reads it back', async () => {
    await store.set('sound', false);

    const other = new KeyValueSettingsStore(kv);
    await expect(other.get()).resolves.toEqual({ ...DEFAULTS, sound: false });
  });

  it('partial stored JSON merges over the defaults (forward-compat)', async () => {
    await kv.set(SETTINGS_KEY, JSON.stringify({ sound: false }));

    await expect(store.get()).resolves.toEqual({ ...DEFAULTS, sound: false });
  });

  it('corrupted JSON falls back to the defaults instead of throwing', async () => {
    await kv.set(SETTINGS_KEY, '{not valid json');

    await expect(store.get()).resolves.toEqual(DEFAULTS);
  });
});
