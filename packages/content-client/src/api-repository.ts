import type { Category, ContentSnapshot, Word } from '@wordfall/content-schema';
import { parseSnapshot } from '@wordfall/content-schema';
import { selectEnabledCategories, selectEnabledWords } from './content-filters';
import type { SnapshotStore } from './snapshot-store';
import type { ContentRepository, SyncResult } from './types';

/**
 * Structural subset of a Fetch API `Response` this repository needs.
 * Declared locally (rather than relying on ambient `dom`/`fetch` lib types)
 * so this package doesn't need the DOM lib to typecheck and so tests can
 * hand in a plain object instead of a real `Response` — the same reasoning
 * as `MmkvLike` in `mmkv-snapshot-store.ts`. A real Fetch API `Response`
 * satisfies this shape structurally, so callers can pass `fetch` itself.
 */
export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  text(): Promise<string>;
}

/** Structural subset of Fetch API `RequestInit` this repository sends. */
export interface FetchInitLike {
  headers?: Record<string, string>;
}

/** Fetch-compatible function this repository is constructed with. */
export type FetchLike = (url: string, init?: FetchInitLike) => Promise<FetchResponseLike>;

const CONTENT_PATH = '/v1/content';
const ETAG_HEADER = 'ETag';
const IF_NONE_MATCH_HEADER = 'If-None-Match';
const NOT_MODIFIED_STATUS = 304;

/**
 * Production `ContentRepository` (§3.3) — the F-SYNC sync engine. Talks to
 * the content service (§3.5) over an injected `fetchFn`, persists validated
 * responses to an injected `SnapshotStore`, and always has *something* to
 * serve reads from: the in-memory current snapshot, falling back to what's
 * persisted, falling back to the bundled `seed` (D8) when neither is
 * available (F-SYNC-02).
 *
 * Atomicity (F-SYNC-04): the in-memory snapshot and the persisted store are
 * only swapped together, and only after the response body has been fully
 * validated by `parseSnapshot`. Anything that goes wrong before that point —
 * a network failure, a non-2xx/304 status, a body that isn't valid JSON, a
 * body that is valid JSON but fails schema validation, or the persist itself
 * failing — leaves both the in-memory snapshot and the store exactly as they
 * were, and reports a `SyncResult` rather than throwing.
 */
export class ApiContentRepository implements ContentRepository {
  private current: ContentSnapshot | null = null;
  private currentEtag: string | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly fetchFn: FetchLike,
    private readonly store: SnapshotStore,
    private readonly seed: ContentSnapshot,
  ) {}

  async getSnapshot(): Promise<ContentSnapshot> {
    return this.resolveSnapshot();
  }

  async getCategories(): Promise<Category[]> {
    return selectEnabledCategories(await this.resolveSnapshot());
  }

  async getWords(categoryId: string): Promise<Word[]> {
    return selectEnabledWords(await this.resolveSnapshot(), categoryId);
  }

  async sync(): Promise<SyncResult> {
    const startedAt = Date.now();
    // `resolveSnapshot()` is also the source of `fromVersion`'s fallback: if
    // nothing has ever been persisted, the baseline is the seed, so a
    // first-ever sync reports `fromVersion` as the seed's `contentVersion`.
    const baseline = await this.resolveSnapshot();
    const fromVersion = baseline.contentVersion;

    let response: FetchResponseLike;
    try {
      // Called via a detached reference `(0, this.fetchFn)(...)` rather than
      // `this.fetchFn(...)`: a method call would bind `this` inside fetchFn
      // to this repository instance, and a real global `fetch` brand-checks
      // its receiver (must be `window`/`undefined`, never an arbitrary
      // object) — so `new ApiContentRepository(baseUrl, fetch, ...)` would
      // throw "Illegal invocation" on every call, masked here as failed/network.
      response = await (0, this.fetchFn)(`${this.baseUrl}${CONTENT_PATH}`, { headers: this.conditionalHeaders() });
    } catch {
      return this.failed('network', startedAt);
    }

    if (response.status === NOT_MODIFIED_STATUS) {
      return { result: 'not-modified', latencyMs: elapsedSince(startedAt) };
    }

    if (!response.ok) {
      return this.failed('http', startedAt);
    }

    let snapshot: ContentSnapshot | null;
    try {
      // parseSnapshot itself never throws (§C1 contract) — the only things
      // that can throw here are reading the body and JSON.parse, both of
      // which are transport-level failures (truncated/garbage body), not
      // schema failures.
      snapshot = parseSnapshot(JSON.parse(await response.text()));
    } catch {
      return this.failed('network', startedAt);
    }

    if (!snapshot) {
      return this.failed('schema', startedAt);
    }

    const etag = response.headers.get(ETAG_HEADER) ?? '';
    try {
      await this.store.write(etag, snapshot);
    } catch {
      // Persisting failed: swapping the in-memory snapshot anyway would
      // leave memory and disk disagreeing about the current content, which
      // is exactly the torn state F-SYNC-04 rules out. There's no dedicated
      // `SyncResult` reason for a storage failure, so it surfaces the same
      // as any other environment failure that prevented a sync.
      return this.failed('network', startedAt);
    }

    this.current = snapshot;
    this.currentEtag = etag;

    return { result: 'updated', fromVersion, toVersion: snapshot.contentVersion, latencyMs: elapsedSince(startedAt) };
  }

  /**
   * The effective current snapshot: in-memory (already resolved, whether
   * from a prior call, a prior sync, or the seed) → persisted store → seed.
   * Memoizes into `this.current` so repeated reads (and `sync()`'s baseline
   * lookup) don't keep re-hitting the store.
   *
   * `store.read()` may reject (e.g. corrupt persisted JSON throwing inside
   * `JSON.parse`) — this is the one place in the repository that catches
   * that, falling through to the seed, per the frozen contract.
   */
  private async resolveSnapshot(): Promise<ContentSnapshot> {
    if (this.current) {
      return this.current;
    }

    try {
      const persisted = await this.store.read();
      if (persisted) {
        this.current = persisted.snapshot;
        this.currentEtag = persisted.etag;
        return this.current;
      }
    } catch {
      // Fall through to the seed below.
    }

    this.current = this.seed;
    this.currentEtag = null;
    return this.current;
  }

  /** `If-None-Match` when a persisted etag exists; no header at all otherwise. */
  private conditionalHeaders(): Record<string, string> {
    return this.currentEtag !== null ? { [IF_NONE_MATCH_HEADER]: this.currentEtag } : {};
  }

  private failed(reason: 'network' | 'schema' | 'http', startedAt: number): SyncResult {
    return { result: 'failed', reason, latencyMs: elapsedSince(startedAt) };
  }
}

function elapsedSince(startedAt: number): number {
  return Date.now() - startedAt;
}
