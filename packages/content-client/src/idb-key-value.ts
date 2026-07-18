import { createStore, del, get, set, type UseStore } from 'idb-keyval';
import type { KeyValue } from './key-value';

const DB_NAME = 'wordfall-content';
const STORE_NAME = 'key-value';

/**
 * Web `KeyValue` port backed by IndexedDB via idb-keyval.
 *
 * Accepts an optional idb-keyval `UseStore` for injection (tests point this
 * at a fresh, isolated database). `RecentWordsStore` and `StatsStore` should
 * each be constructed with their own `IdbKeyValue` pointed at a distinct
 * store name, so `StatsStore.resetAll()` — which deletes every key it
 * knows about — can never reach recent-words data.
 */
export class IdbKeyValue implements KeyValue {
  private readonly store: UseStore;

  constructor(store: UseStore = createStore(DB_NAME, STORE_NAME)) {
    this.store = store;
  }

  async get(key: string): Promise<string | undefined> {
    return get<string>(key, this.store);
  }

  async set(key: string, value: string): Promise<void> {
    await set(key, value, this.store);
  }

  async delete(key: string): Promise<void> {
    await del(key, this.store);
  }
}
