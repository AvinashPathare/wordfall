import type { ContentSnapshot } from '@wordfall/content-schema';
import type { SnapshotStore } from './snapshot-store';

/**
 * Structural subset of react-native-mmkv's `MMKV` instance this store needs.
 * Declared locally instead of importing `react-native-mmkv` directly: it's a
 * native module that can only be instantiated inside a React Native runtime,
 * so importing it here would (a) drag React Native into this pure package's
 * dependency tree and (b) make the store impossible to instantiate in
 * node/vitest. Mobile app code constructs the real `MMKV` instance (which
 * satisfies this shape) and injects it; tests inject a plain in-memory fake.
 */
export interface MmkvLike {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  // Unused by MmkvSnapshotStore itself (a `write` fully overwrites the entry
  // key, so nothing here ever needs deleting) — kept on the type because a
  // real `MMKV` instance always has it, and it's part of the small structural
  // surface an injected mobile key-value store is expected to expose.
  delete(key: string): void;
}

const ENTRY_KEY = 'snapshot';

interface StoredEntry {
  etag: string;
  snapshot: ContentSnapshot;
}

/**
 * Mobile `SnapshotStore` backed by an injected MMKV-like synchronous
 * key-value storage. The persisted entry lives under a single key as one
 * JSON string (F-SYNC-04): `write` is one synchronous `set` call, so
 * there's no window where a reader can observe a torn etag/snapshot pair.
 */
export class MmkvSnapshotStore implements SnapshotStore {
  constructor(
    private readonly storage: MmkvLike,
    private readonly key: string = ENTRY_KEY,
  ) {}

  async read(): Promise<{ etag: string; snapshot: ContentSnapshot } | null> {
    const raw = this.storage.getString(this.key);
    if (raw === undefined) {
      return null;
    }

    const parsed = JSON.parse(raw) as StoredEntry;
    return { etag: parsed.etag, snapshot: parsed.snapshot };
  }

  async write(etag: string, snapshot: ContentSnapshot): Promise<void> {
    const payload: StoredEntry = { etag, snapshot };
    this.storage.set(this.key, JSON.stringify(payload));
  }
}
