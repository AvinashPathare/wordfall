import type { Category, ContentSnapshot, Word } from '@wordfall/content-schema';

/**
 * Outcome of a `ContentRepository.sync()` call (§3.3). `updated` and
 * `not-modified` are the two "sync actually talked to the network and
 * something/nothing changed" outcomes; `failed` covers every way that can go
 * wrong (`network`: request never completed, response body couldn't be read
 * as JSON, or the result couldn't be persisted; `schema`: response body
 * didn't validate against `parseSnapshot`; `http`: non-2xx, non-304 status).
 * `latencyMs` is always present so callers can report sync timing regardless
 * of outcome.
 */
export type SyncResult =
  | { result: 'updated'; fromVersion: number; toVersion: number; latencyMs: number }
  | { result: 'not-modified'; latencyMs: number }
  | { result: 'failed'; reason: 'network' | 'schema' | 'http'; latencyMs: number };

/**
 * Read/sync surface every client screen depends on (§3.3). Implementations:
 * `SeedContentRepository` (offline-only, backed by the bundled build-time
 * seed, D8) and `ApiContentRepository` (Task C4 — the production sync
 * engine, which falls back to a seed of this same shape when nothing is
 * persisted yet).
 *
 * Lives in its own module (rather than alongside either implementation) so
 * neither repository has to import the other just to share these types.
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
