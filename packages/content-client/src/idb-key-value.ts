import { createStore, del, get, set, type UseStore } from 'idb-keyval';
import type { KeyValue } from './key-value';

// A distinct database from `IdbSnapshotStore`'s `wordfall-content` — not just
// a distinct object-store name within it. idb-keyval's `createStore` opens
// its database with `indexedDB.open(dbName)` (no version), and the object
// store is only created in `onupgradeneeded`, which fires solely on first
// creation of that *database*. Two default-constructed stores sharing one
// database name but naming different object stores would race: whichever
// one opens the (already-created) database second gets no
// `onupgradeneeded` and thus no object store, so every `get`/`set`/`delete`
// on it throws `NotFoundError`. One database per idb-keyval custom store
// sidesteps this entirely (idb-keyval's own guidance for multiple stores).
const DB_NAME = 'wordfall-key-value';
const STORE_NAME = 'key-value';

/**
 * Web `KeyValue` port backed by IndexedDB via idb-keyval, in its own
 * database separate from `IdbSnapshotStore`'s (see `DB_NAME` above).
 *
 * Accepts an optional idb-keyval `UseStore` for injection (tests point this
 * at a fresh, isolated database); production code can rely on the default.
 * `RecentWordsStore` and `StatsStore` share one `IdbKeyValue` instance (and
 * so this one database) but stay isolated from each other via their own key
 * prefixes (`recent-words:` / `stats:`) — `StatsStore.resetAll()` only ever
 * deletes the `stats:`-prefixed keys it recorded in its own index, so it
 * can't reach recent-words data.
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
