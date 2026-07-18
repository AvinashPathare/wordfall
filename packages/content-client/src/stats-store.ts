import type { KeyValue } from './key-value';

const STATS_KEY_PREFIX = 'stats:';
const INDEX_KEY = 'stats:__index__';

/** Fresh zeroed stats for a category with no recorded rounds — a new object every call, so callers can't mutate a shared default. */
function zeroStats(): CategoryStats {
  return { played: 0, won: 0, streak: 0, bestStreak: 0 };
}

/** Per-category play stats (F-SET-02/03). */
export interface CategoryStats {
  played: number;
  won: number;
  streak: number;
  bestStreak: number;
}

/** Local win/loss/streak stats, per category (F-SET-02/03). */
export interface StatsStore {
  /** Zeroed stats for a category that has never recorded a round. */
  get(categoryId: string): Promise<CategoryStats>;
  /** Records one finished round: increments played (and won, if `won`), updates streak/bestStreak. */
  record(categoryId: string, won: boolean): Promise<void>;
  /** Clears every category's recorded stats (F-SET-03). */
  resetAll(): Promise<void>;
}

/**
 * `StatsStore` over a `KeyValue` port (idb on web, MMKV on mobile, an
 * in-memory fake in tests — see `key-value.ts`). Each category's stats
 * persist as one JSON object under its own key.
 *
 * `resetAll` has to reach every category ever recorded, but the `KeyValue`
 * port has no "list keys" or "clear everything" operation (kept minimal on
 * purpose — see `key-value.ts`). So `record` also maintains a small index of
 * known category ids under a fixed key, and `resetAll` reads that index to
 * know what to delete, then deletes the index itself.
 */
export class KeyValueStatsStore implements StatsStore {
  constructor(private readonly storage: KeyValue) {}

  async get(categoryId: string): Promise<CategoryStats> {
    const raw = await this.storage.get(statsKey(categoryId));
    return raw === undefined ? zeroStats() : (JSON.parse(raw) as CategoryStats);
  }

  async record(categoryId: string, won: boolean): Promise<void> {
    const current = await this.get(categoryId);
    const streak = won ? current.streak + 1 : 0;
    const next: CategoryStats = {
      played: current.played + 1,
      won: current.won + (won ? 1 : 0),
      streak,
      bestStreak: Math.max(current.bestStreak, streak),
    };

    await this.storage.set(statsKey(categoryId), JSON.stringify(next));
    await this.addToIndex(categoryId);
  }

  async resetAll(): Promise<void> {
    const categoryIds = await this.readIndex();
    for (const categoryId of categoryIds) {
      await this.storage.delete(statsKey(categoryId));
    }
    await this.storage.delete(INDEX_KEY);
  }

  private async readIndex(): Promise<string[]> {
    const raw = await this.storage.get(INDEX_KEY);
    return raw === undefined ? [] : (JSON.parse(raw) as string[]);
  }

  private async addToIndex(categoryId: string): Promise<void> {
    const ids = await this.readIndex();
    if (!ids.includes(categoryId)) {
      await this.storage.set(INDEX_KEY, JSON.stringify([...ids, categoryId]));
    }
  }
}

function statsKey(categoryId: string): string {
  return `${STATS_KEY_PREFIX}${categoryId}`;
}
