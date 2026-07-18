/**
 * Minimal async key-value persistence port (§3.3: `RecentWordsStore` and
 * `StatsStore` both sit "over a `KeyValue` port implemented by idb/MMKV").
 * Each store persists its per-category state as a JSON string under a key it
 * derives from the category id — get/set/delete is the entire storage
 * primitive either one needs, so the port stays this small rather than
 * growing into a generic storage framework. Implementations: `IdbKeyValue`
 * (web), `MmkvKeyValue` (mobile), `MemoryKeyValue` (tests).
 */
export interface KeyValue {
  /** Resolves to the stored value, or `undefined` when the key was never set (or was deleted). */
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** In-memory `KeyValue` for tests. */
export class MemoryKeyValue implements KeyValue {
  private readonly entries = new Map<string, string>();

  async get(key: string): Promise<string | undefined> {
    return this.entries.get(key);
  }

  async set(key: string, value: string): Promise<void> {
    this.entries.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.entries.delete(key);
  }
}
