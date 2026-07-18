import type { KeyValue } from './key-value';

const SETTINGS_KEY = 'settings:v1';

/** Settings for a fresh install, or when nothing has been persisted yet. */
const DEFAULTS: Settings = { sound: true, haptics: true, reduceMotionOverride: false };

/** Persisted user preferences (F-SET-01). Frozen contract — do not change this shape without updating §3.3. */
export interface Settings {
  sound: boolean;
  haptics: boolean;
  reduceMotionOverride: boolean;
}

/** Local settings persistence, shared by mobile (H6) and web (G6, M3). */
export interface SettingsStore {
  get(): Promise<Settings>;
  set<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void>;
}

/**
 * `SettingsStore` over a `KeyValue` port (idb on web, MMKV on mobile, an
 * in-memory fake in tests — see `key-value.ts`). The whole settings object
 * persists as one JSON value under a single fixed key.
 *
 * `get` merges the stored object over `DEFAULTS` rather than returning it
 * as-is, so a value persisted by an older app version that predates a newly
 * added setting still reads back with that setting at its default
 * (forward-compat). Unparseable JSON — corrupted storage, or a future
 * incompatible format — falls back to the defaults instead of throwing.
 */
export class KeyValueSettingsStore implements SettingsStore {
  constructor(private readonly storage: KeyValue) {}

  async get(): Promise<Settings> {
    const raw = await this.storage.get(SETTINGS_KEY);
    if (raw === undefined) {
      return { ...DEFAULTS };
    }

    try {
      return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
    } catch {
      return { ...DEFAULTS };
    }
  }

  async set<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
    const current = await this.get();
    const next: Settings = { ...current, [key]: value };
    await this.storage.set(SETTINGS_KEY, JSON.stringify(next));
  }
}
