import { createStore, get, set, type UseStore } from 'idb-keyval';
import type { ContentSnapshot } from '@wordfall/content-schema';
import type { SnapshotStore } from './snapshot-store';

const DB_NAME = 'wordfall-content';
const STORE_NAME = 'snapshot-store';
const ENTRY_KEY = 'snapshot';

interface StoredEntry {
  etag: string;
  snapshot: ContentSnapshot;
}

/**
 * Web `SnapshotStore` backed by IndexedDB via idb-keyval. The persisted
 * entry lives under a single key as one JSON string (F-SYNC-04): `write` is
 * one `IDBObjectStore.put`, so there's no window where a reader can observe
 * a torn etag/snapshot pair.
 *
 * Accepts an optional idb-keyval `UseStore` for injection (tests point this
 * at a fresh, isolated database); production code can rely on the default,
 * which lazily opens the shared Wordfall content database on first use.
 */
export class IdbSnapshotStore implements SnapshotStore {
  private readonly store: UseStore;

  constructor(store: UseStore = createStore(DB_NAME, STORE_NAME)) {
    this.store = store;
  }

  async read(): Promise<{ etag: string; snapshot: ContentSnapshot } | null> {
    const raw = await get<string>(ENTRY_KEY, this.store);
    if (raw === undefined) {
      return null;
    }

    const parsed = JSON.parse(raw) as StoredEntry;
    return { etag: parsed.etag, snapshot: parsed.snapshot };
  }

  async write(etag: string, snapshot: ContentSnapshot): Promise<void> {
    const payload: StoredEntry = { etag, snapshot };
    await set(ENTRY_KEY, JSON.stringify(payload), this.store);
  }
}
