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
 * `InstallId` over a `KeyValue` port: an id (`crypto.randomUUID()` by
 * default) persisted under `INSTALL_ID_STORAGE_KEY`. `get()` is a read, and
 * only writes (create-then-persist) the first time it's ever called for a
 * given storage. `reset()` always writes: generating a new id and
 * persisting it in a single `set` call is enough atomicity for this —
 * there's no prior value to reconcile against.
 *
 * `generateId` (M3-8, M3-5 review — the Hermes `crypto.randomUUID` landmine):
 * injectable, defaulting to `crypto.randomUUID` — zero behavior change for
 * every caller that doesn't pass one. Mobile's JS engine (Hermes) very
 * likely does NOT implement `crypto.randomUUID` (Hermes targets the ES spec,
 * not the WHATWG Crypto spec browsers/Node ship), and a hardcoded call would
 * throw a TypeError that `PostHogTransport.schedule()`'s fire-and-forget
 * `.catch(() => undefined)` silently swallows — mobile analytics would never
 * send a single event, with no visible error anywhere. `createPostHogTransport`
 * threads its own optional `generateId` option through to here; apps/mobile's
 * composition root wires it to expo-crypto's `Crypto.randomUUID()` (a real
 * native implementation, not a Hermes-runtime built-in).
 */
export class KeyValueInstallId implements InstallId {
  constructor(
    private readonly storage: KeyValue,
    private readonly generateId: () => string = () => crypto.randomUUID()
  ) {}

  async get(): Promise<string> {
    const existing = await this.storage.get(INSTALL_ID_STORAGE_KEY);
    if (existing !== undefined) return existing;
    return this.regenerate();
  }

  async reset(): Promise<string> {
    return this.regenerate();
  }

  private async regenerate(): Promise<string> {
    const id = this.generateId();
    await this.storage.set(INSTALL_ID_STORAGE_KEY, id);
    return id;
  }
}
