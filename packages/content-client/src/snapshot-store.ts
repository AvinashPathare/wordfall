import type { ContentSnapshot } from '@wordfall/content-schema';

/**
 * Persistence port for the content sync engine (§3.3, F-SYNC-04). Every
 * implementation must persist `etag` and `snapshot` together as a single
 * write, so a `read()` can never observe an etag from one sync paired with a
 * snapshot from another.
 */
export interface SnapshotStore {
  /** Resolves to the persisted entry, or `null` when nothing has been written yet. */
  read(): Promise<{ etag: string; snapshot: ContentSnapshot } | null>;
  /** Atomically replaces any previously persisted entry with this one. */
  write(etag: string, snapshot: ContentSnapshot): Promise<void>;
}

/**
 * In-memory `SnapshotStore` for tests. Holds at most one entry — each
 * `write` replaces the previous one outright, which is the atomic swap the
 * interface promises (trivially true here: a single field assignment).
 */
export class MemorySnapshotStore implements SnapshotStore {
  private entry: { etag: string; snapshot: ContentSnapshot } | null = null;

  async read(): Promise<{ etag: string; snapshot: ContentSnapshot } | null> {
    return this.entry;
  }

  async write(etag: string, snapshot: ContentSnapshot): Promise<void> {
    this.entry = { etag, snapshot };
  }
}
