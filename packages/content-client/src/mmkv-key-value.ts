import type { KeyValue } from './key-value';
import type { MmkvLike } from './mmkv-snapshot-store';

/**
 * Mobile `KeyValue` port backed by an injected MMKV-like synchronous
 * storage. Reuses `MmkvLike` from `mmkv-snapshot-store.ts` — same structural
 * subset of react-native-mmkv's `MMKV` instance (getString/set/delete), so
 * app code can inject one real `MMKV` instance to back both this and
 * `MmkvSnapshotStore`. See that file for why the shape is declared locally
 * instead of importing `react-native-mmkv` directly.
 */
export class MmkvKeyValue implements KeyValue {
  constructor(private readonly storage: MmkvLike) {}

  async get(key: string): Promise<string | undefined> {
    return this.storage.getString(key);
  }

  async set(key: string, value: string): Promise<void> {
    this.storage.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.storage.delete(key);
  }
}
