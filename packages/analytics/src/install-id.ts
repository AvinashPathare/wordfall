import type { KeyValue } from './key-value';

/** Storage key for the persisted anonymous install id. */
export const INSTALL_ID_STORAGE_KEY = 'analytics:install-id:v1';

/** Anonymous per-install identity, persisted in `KeyValue`. */
export interface InstallId {
  /** The current install id, creating and persisting one on first use. */
  get(): Promise<string>;
  /** Generates and persists a new install id (e.g. after a user resets/reinstalls), returning it. */
  reset(): Promise<string>;
}

/**
 * `InstallId` over a `KeyValue` port: a `crypto.randomUUID()` persisted
 * under `INSTALL_ID_STORAGE_KEY`. `get()` is a read, and only writes
 * (create-then-persist) the first time it's ever called for a given
 * storage. `reset()` always writes: generating a new uuid and persisting it
 * in a single `set` call is enough atomicity for this — there's no prior
 * value to reconcile against.
 */
export class KeyValueInstallId implements InstallId {
  constructor(private readonly storage: KeyValue) {}

  async get(): Promise<string> {
    const existing = await this.storage.get(INSTALL_ID_STORAGE_KEY);
    if (existing !== undefined) return existing;
    return this.regenerate();
  }

  async reset(): Promise<string> {
    return this.regenerate();
  }

  private async regenerate(): Promise<string> {
    const id = crypto.randomUUID();
    await this.storage.set(INSTALL_ID_STORAGE_KEY, id);
    return id;
  }
}
