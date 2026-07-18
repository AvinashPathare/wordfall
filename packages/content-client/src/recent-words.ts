import type { KeyValue } from './key-value';

const MAX_RECENT = 5;
const KEY_PREFIX = 'recent-words:';

/**
 * Last-5 exclusion persistence (§3.3, F-PLAY-01): tracks, per category, the
 * ids of the most recently played words so round selection (game-core) can
 * exclude them from the next pick. Frozen contract — do not change this
 * shape without updating §3.3.
 */
export interface RecentWordsStore {
  get(categoryId: string): Promise<string[]>;
  push(categoryId: string, wordId: string): Promise<void>;
}

/**
 * `RecentWordsStore` over a `KeyValue` port (idb on web, MMKV on mobile, an
 * in-memory fake in tests — see `key-value.ts`). Each category's recent list
 * persists as one JSON array under its own key, oldest first.
 *
 * `push` unconditionally appends and slices to the last 5: eviction is pure
 * push order, with no de-duplication. A word played twice in a row (which
 * round selection shouldn't normally allow, since it excludes these ids) can
 * legitimately appear twice in the list — that's the simplest reading of
 * "keeps at most 5, oldest evicted" and matches a plain fixed-size FIFO.
 */
export class KeyValueRecentWordsStore implements RecentWordsStore {
  constructor(private readonly storage: KeyValue) {}

  async get(categoryId: string): Promise<string[]> {
    const raw = await this.storage.get(recentWordsKey(categoryId));
    return raw === undefined ? [] : (JSON.parse(raw) as string[]);
  }

  async push(categoryId: string, wordId: string): Promise<void> {
    const recent = await this.get(categoryId);
    const next = [...recent, wordId].slice(-MAX_RECENT);
    await this.storage.set(recentWordsKey(categoryId), JSON.stringify(next));
  }
}

function recentWordsKey(categoryId: string): string {
  return `${KEY_PREFIX}${categoryId}`;
}
