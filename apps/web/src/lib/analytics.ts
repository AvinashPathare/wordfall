import type { Analytics, AnalyticsEvent, KeyValue } from '@wordfall/analytics';
import { createPostHogTransport } from '@wordfall/analytics';

/**
 * Placeholder `Analytics` implementation for G1 — still the default
 * whenever `VITE_POSTHOG_KEY` isn't set (see `createAnalytics` below): dev
 * builds without the key, CI, and any environment that never configures
 * PostHog all keep this exact behavior. In dev, every tracked event is
 * logged via `console.debug` so it's visible while building later screens;
 * production builds are a silent no-op.
 */
export class NoopAnalytics implements Analytics {
  track(event: AnalyticsEvent): void {
    if (import.meta.env.DEV) {
      console.debug('[analytics]', event);
    }
  }

  reset(): void {
    if (import.meta.env.DEV) {
      console.debug('[analytics] reset');
    }
  }
}

/** PostHog's default US-region cloud ingestion host — see `@wordfall/analytics`'s `PostHogTransportOptions.host` doc comment for why this exact value is the documented example. Only used as a fallback when `VITE_POSTHOG_HOST` isn't set; a self-hosted or EU-region deployment overrides it via that env var. */
const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com';

/**
 * `isOnline` for the web transport: `navigator.onLine` plus `online`/
 * `offline` window event listeners keeping a local flag current, rather
 * than re-reading `navigator.onLine` directly on every poll. Either
 * approach is equally *correct* (`navigator.onLine` is already a live
 * property — nothing here is fixing staleness); this one exists because the
 * transport's own contract ("no internal retry loop — the caller
 * re-triggers `flush` on the next opportunity... or a detected connectivity
 * change", `packages/analytics/src/queue.ts`) calls out reconnection as a
 * legitimate trigger, and only an explicit listener gives us a hook to
 * someday act on that (today it just keeps the flag current; the queue's
 * own documented recovery path — "the next tracked event" — already covers
 * actually resuming a stalled flush, so no extra flush-nudging machinery is
 * added here, matching the M3 "lean, no over-engineering" calibration).
 * Listeners are only registered when the real transport is actually
 * constructed (i.e. never when `VITE_POSTHOG_KEY` is unset).
 */
function createIsOnline(): () => boolean {
  let online = navigator.onLine;
  window.addEventListener('online', () => {
    online = true;
  });
  window.addEventListener('offline', () => {
    online = false;
  });
  return () => online;
}

/**
 * M3-8 wiring: constructs the real PostHog transport when `VITE_POSTHOG_KEY`
 * is set at build time, else returns the `NoopAnalytics` above unchanged —
 * every existing dev/CI build without the key stays exactly as
 * network-silent as before this task (the M3 global constraint: "analytics
 * transports are no-ops when their key env var is absent"). Reads
 * `import.meta.env` fresh on every call, mirroring `Play.tsx`'s own
 * `VITE_E2E` read.
 *
 * `storage`: the composition root's OWN already-constructed `IdbKeyValue`
 * instance (`main.tsx`) — the same one `recent`/`stats`/`settings` share —
 * passed in rather than built here. `@wordfall/analytics`'s own keys
 * (`analytics:install-id:v1`, `analytics:queue:v1`, `analytics:queue-cursor:v1`)
 * are namespaced distinctly from `recent-words:`/`stats:`/`settings:v1`, so
 * sharing one store is safe — see `IdbKeyValue`'s own doc comment for the
 * established convention this follows.
 *
 * `generateId` is deliberately NOT overridden here (the option stays
 * `undefined`, so `createPostHogTransport` falls back to its own default,
 * the global `crypto.randomUUID`): every real browser Vite targets
 * implements it, unlike Hermes on mobile (React Native's JS engine, which
 * very likely doesn't — see `apps/mobile/src/lib/analytics.ts`'s
 * `createAnalytics` for that platform's `expo-crypto` workaround and the
 * full derivation of why it's needed there and not here).
 */
export function createAnalytics(storage: KeyValue): Analytics {
  const apiKey = import.meta.env.VITE_POSTHOG_KEY;
  if (!apiKey) {
    return new NoopAnalytics();
  }

  return createPostHogTransport({
    apiKey,
    host: import.meta.env.VITE_POSTHOG_HOST ?? DEFAULT_POSTHOG_HOST,
    // Detached reference, not `fetch.bind(window)` — see
    // `ApiContentRepository`'s own doc comment (and `main.tsx`'s identical
    // `fetch` usage) on why a bound *method* call is exactly what trips a
    // real `fetch` implementation's receiver brand-check.
    fetchFn: fetch,
    storage,
    isOnline: createIsOnline(),
  });
}
