/**
 * Structural mirror of `@wordfall/content-client`'s frozen `KeyValue` port
 * (get/set/delete over string keys and string values — see that package's
 * `key-value.ts`). Declared locally rather than imported: this package's §2
 * boundary (`eslint.config.cjs`) forbids `@wordfall/analytics` from
 * importing any other workspace package, including type-only imports. Any
 * real `KeyValue` implementation (`IdbKeyValue`, `MmkvKeyValue`, an
 * in-memory fake, ...) satisfies this interface structurally, so callers
 * inject their existing instance unchanged.
 */
export interface KeyValue {
  /** Resolves to the stored value, or `undefined` when the key was never set (or was deleted). */
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}
