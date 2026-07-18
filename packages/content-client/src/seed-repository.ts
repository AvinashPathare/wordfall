import type { Category, ContentSnapshot, Word } from '@wordfall/content-schema';

/**
 * Outcome of a `ContentRepository.sync()` call (§3.3). `updated` and
 * `not-modified` are the two "sync actually talked to the network and
 * something/nothing changed" outcomes; `failed` covers every way that can go
 * wrong (`network`: request never completed; `schema`: response body didn't
 * validate against `parseSnapshot`; `http`: non-2xx status). `latencyMs` is
 * always present so callers can report sync timing regardless of outcome.
 */
export type SyncResult =
  | { result: 'updated'; fromVersion: number; toVersion: number; latencyMs: number }
  | { result: 'not-modified'; latencyMs: number }
  | { result: 'failed'; reason: 'network' | 'schema' | 'http'; latencyMs: number };

/**
 * Read/sync surface every client screen depends on (§3.3). Implementations:
 * `SeedContentRepository` (this file — offline-only, backed by the bundled
 * build-time seed, D8) and `ApiContentRepository` (Task C4 — the production
 * sync engine, which falls back to a seed of this same shape when nothing is
 * persisted yet).
 */
export interface ContentRepository {
  /** Never rejects: persisted snapshot when one exists, otherwise the seed. */
  getSnapshot(): Promise<ContentSnapshot>;
  /** Enabled only, sorted by `order`; categories with zero enabled words filtered (F-CAT-02/04). */
  getCategories(): Promise<Category[]>;
  /** Enabled only. */
  getWords(categoryId: string): Promise<Word[]>;
  /** Never rejects, never blocks play (F-SYNC-03). */
  sync(): Promise<SyncResult>;
}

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
    return this.seed.categories
      .filter((category) => category.enabled)
      .filter((category) => this.seed.words.some((word) => word.categoryId === category.id && word.enabled))
      .sort((a, b) => a.order - b.order);
  }

  async getWords(categoryId: string): Promise<Word[]> {
    return this.seed.words.filter((word) => word.categoryId === categoryId && word.enabled);
  }

  async sync(): Promise<SyncResult> {
    return { result: 'failed', reason: 'network', latencyMs: 0 };
  }
}
