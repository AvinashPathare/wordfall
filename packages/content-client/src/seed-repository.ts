import type { Category, ContentSnapshot, Word } from '@wordfall/content-schema';
import { selectEnabledCategories, selectEnabledWords } from './content-filters';
import type { ContentRepository, SyncResult } from './types';

/**
 * `ContentRepository` backed entirely by a bundled seed snapshot (D8) — no
 * network involved. The seed is supplied by the caller (apps import the
 * build-time-generated `seed.json`, run it through `parseSnapshot`, and pass
 * the result in), so this class never parses or fetches anything itself.
 *
 * `sync()` always reports `failed`/`network`: a seed repository has nothing
 * to sync with. Clients that need live updates use `ApiContentRepository`
 * (C4) instead, which uses a seed like this one only as its offline fallback.
 */
export class SeedContentRepository implements ContentRepository {
  constructor(private readonly seed: ContentSnapshot) {}

  async getSnapshot(): Promise<ContentSnapshot> {
    return this.seed;
  }

  async getCategories(): Promise<Category[]> {
    return selectEnabledCategories(this.seed);
  }

  async getWords(categoryId: string): Promise<Word[]> {
    return selectEnabledWords(this.seed, categoryId);
  }

  async sync(): Promise<SyncResult> {
    return { result: 'failed', reason: 'network', latencyMs: 0 };
  }
}
