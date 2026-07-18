import { createStore, get, set, type UseStore } from 'idb-keyval';
import { parseSnapshot, type ContentSnapshot } from '@wordfall/content-schema';
import type { SnapshotStore } from './snapshot-store';

const DB_NAME = 'wordfall-content';
const STORE_NAME = 'snapshot-store';
const ENTRY_KEY = 'snapshot';

interface StoredEntry {
  etag: string;
  snapshot: ContentSnapshot;
}

/**
 * Shape-checks a `JSON.parse`d persisted entry before trusting it (Important
 * finding #5): corrupt-but-parseable storage (e.g. `"42"`, `{"etag":1}`, or a
 * `snapshot` that no longer validates against the schema) must not silently
 * become `{ etag: undefined, snapshot: undefined }` — that flows into
 * `ApiContentRepository`'s in-memory snapshot and breaks its "never rejects"
 * contract downstream. Throws on any mismatch, which `read()` lets propagate
 * so `ApiContentRepository.resolveSnapshot()`'s existing catch-and-fall-back-
 * to-seed handles it exactly like any other corrupt-storage read failure.
 */
function toStoredEntry(parsed: unknown): StoredEntry {
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof (parsed as { etag?: unknown }).etag !== 'string' ||
    typeof (parsed as { snapshot?: unknown }).snapshot !== 'object' ||
    (parsed as { snapshot?: unknown }).snapshot === null
  ) {
    throw new Error('IdbSnapshotStore: corrupt persisted entry (unexpected shape)');
  }

  const snapshot = parseSnapshot((parsed as { snapshot: unknown }).snapshot);
  if (!snapshot) {
    throw new Error('IdbSnapshotStore: corrupt persisted entry (snapshot failed schema validation)');
  }

  return { etag: (parsed as { etag: string }).etag, snapshot };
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

    return toStoredEntry(JSON.parse(raw));
  }

  async write(etag: string, snapshot: ContentSnapshot): Promise<void> {
    const payload: StoredEntry = { etag, snapshot };
    await set(ENTRY_KEY, JSON.stringify(payload), this.store);
  }
}
