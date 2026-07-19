import type { Analytics, AnalyticsEvent } from './events';
import { KeyValueInstallId } from './install-id';
import type { KeyValue } from './key-value';
import { PersistentQueue } from './queue';

/**
 * Structural subset of a Fetch API `Response` this transport needs.
 * Declared locally (rather than relying on ambient `dom`/`fetch` lib types)
 * so this package doesn't need the DOM lib to typecheck and so tests can
 * hand in a plain object instead of a real `Response` — the same reasoning
 * as `FetchResponseLike` in `@wordfall/content-client`'s `api-repository.ts`.
 * A real Fetch API `Response` satisfies this shape structurally, so callers
 * can pass `fetch` itself.
 */
export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
}

/** Structural subset of Fetch API `RequestInit` this transport sends. */
export interface FetchInitLike {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

/** Fetch-compatible function this transport is constructed with — never the global `fetch` directly, always injected. */
export type FetchLike = (url: string, init?: FetchInitLike) => Promise<FetchResponseLike>;

export interface PostHogTransportOptions {
  /**
   * PostHog project API key. `undefined` or `''` produces a silent no-op
   * `Analytics` (zero network, zero storage) — the same contract as the
   * placeholder `NoopAnalytics` apps use before this transport is wired in.
   * The app reads this from `VITE_POSTHOG_KEY` / `EXPO_PUBLIC_POSTHOG_KEY`;
   * this package never reads env itself.
   */
  apiKey: string | undefined;
  /** PostHog host, e.g. `https://us.i.posthog.com` — the app reads this from `VITE_POSTHOG_HOST` / `EXPO_PUBLIC_POSTHOG_HOST`. */
  host: string;
  fetchFn: FetchLike;
  storage: KeyValue;
  /** Connectivity signal the transport polls before every send attempt (and re-polls on the next trigger after a failure — no internal retry loop). */
  isOnline: () => boolean;
  /**
   * Install-id generator, forwarded to `KeyValueInstallId` (see that class's
   * doc comment for the full derivation). Optional — defaults to
   * `crypto.randomUUID`, so every caller that doesn't pass this gets
   * identical behavior to before this option existed (zero change on web).
   * apps/mobile's composition root passes expo-crypto's `Crypto.randomUUID()`
   * here instead, because Hermes (React Native's JS engine) very likely
   * doesn't implement the global `crypto.randomUUID` this defaults to, and
   * this transport's fire-and-forget error handling would otherwise swallow
   * the resulting TypeError silently — see `install-id.ts`'s doc comment.
   */
  generateId?: () => string;
}

// The classic single-event PostHog capture endpoint (`POST /capture/`, one
// event per request body), chosen over both `/batch/` (PostHog's multi-event
// endpoint) and the newer `/i/v0/e/` ingestion endpoint: this transport
// already serializes sends one at a time through `PersistentQueue.flush`
// (never batches multiple events into one request), so `/batch/`'s only
// actual advantage — fewer round-trips for multiple events — buys nothing
// here without also rewriting the queue to batch, which is more machinery
// than a per-tracked-event, mostly-idle mobile/web game needs. `/capture/`
// is also the most broadly supported shape across self-hosted and
// PostHog-compatible backends (some don't implement the newer endpoints at
// all), which matters more here than shaving bytes off a request that's
// already tiny. Full derivation in the M3-5 report.
const CAPTURE_PATH = '/capture/';

/** The existing no-op contract (see apps' placeholder `NoopAnalytics`): tracking does nothing observable. */
class NoopAnalytics implements Analytics {
  track(): void {
    // Intentionally empty.
  }

  reset(): void {
    // Intentionally empty.
  }
}

interface ResolvedOptions {
  apiKey: string;
  host: string;
  fetchFn: FetchLike;
  isOnline: () => boolean;
}

/**
 * PostHog `Analytics` transport: buffers every tracked event in a
 * `PersistentQueue` (durability first — offline is the normal case for this
 * game, not the exception), then attempts to drain the queue via PostHog's
 * single-event capture endpoint. `track`/`reset` are synchronous per the
 * frozen `Analytics` interface, so the actual storage/network work is
 * fire-and-forget, serialized through `chain` so overlapping calls never
 * race the read-modify-write storage operations `PersistentQueue`/
 * `KeyValueInstallId` do.
 */
class PostHogTransport implements Analytics {
  private readonly queue: PersistentQueue;
  private readonly installId: KeyValueInstallId;
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly options: ResolvedOptions, storage: KeyValue, generateId?: () => string) {
    this.queue = new PersistentQueue(storage);
    this.installId = new KeyValueInstallId(storage, generateId);
  }

  track(event: AnalyticsEvent): void {
    this.schedule(async () => {
      await this.queue.enqueue(event);
      await this.drain();
    });
  }

  reset(): void {
    this.schedule(async () => {
      await this.installId.reset();
    });
  }

  private schedule(task: () => Promise<void>): void {
    this.chain = this.chain.then(task).catch(() => undefined);
  }

  private async drain(): Promise<void> {
    const distinctId = await this.installId.get();
    await this.queue.flush((event) => this.send(event, distinctId));
  }

  private async send(event: AnalyticsEvent, distinctId: string): Promise<boolean> {
    if (!this.options.isOnline()) return false;

    try {
      const { name, ...properties } = event;
      // Detached `(0, this.options.fetchFn)(...)` call, not `this.options.fetchFn(...)`:
      // a method call would bind `this` inside fetchFn to `this.options`, and a real
      // global `fetch` brand-checks its receiver — see api-repository.ts's identical note.
      const response = await (0, this.options.fetchFn)(`${this.options.host}${CAPTURE_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: this.options.apiKey, event: name, distinct_id: distinctId, properties }),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}

/**
 * Builds the PostHog `Analytics` transport (I1). M3-8 wires this into both
 * apps' composition roots with the platform `KeyValue` store and an online
 * signal. Constructed without an `apiKey`, it returns the existing no-op —
 * safe to call unconditionally even when the env var isn't set.
 */
export function createPostHogTransport(options: PostHogTransportOptions): Analytics {
  if (!options.apiKey) {
    return new NoopAnalytics();
  }

  return new PostHogTransport(
    { apiKey: options.apiKey, host: options.host, fetchFn: options.fetchFn, isOnline: options.isOnline },
    options.storage,
    options.generateId,
  );
}
