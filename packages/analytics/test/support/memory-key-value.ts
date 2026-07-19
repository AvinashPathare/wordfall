import type { KeyValue } from '../../src/key-value';

/**
 * In-memory `KeyValue` test double. Deliberately re-implemented here rather
 * than imported from `@wordfall/content-client`'s `MemoryKeyValue`: this
 * package's §2 boundary forbids importing any other workspace package, even
 * from tests (see `src/key-value.ts`), so the fixture is duplicated instead
 * of shared.
 */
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
