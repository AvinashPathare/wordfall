import type { Analytics, AnalyticsEvent, KeyValue } from '@wordfall/analytics';
import { createPostHogTransport } from '@wordfall/analytics';

/**
 * Placeholder `Analytics` implementation — mirrors apps/web's
 * `NoopAnalytics` (src/lib/analytics.ts). Still the default whenever
 * `EXPO_PUBLIC_POSTHOG_KEY` isn't set (see `createAnalytics` below) — dev
 * builds without the key, CI, and any environment that never configures
 * PostHog all keep this exact behavior. In dev, every tracked event is
 * logged via `console.debug` so it's visible while building later screens;
 * production/store builds are a silent no-op (`__DEV__` is the RN
 * equivalent of web's `import.meta.env.DEV`).
 */
export class NoopAnalytics implements Analytics {
  track(event: AnalyticsEvent): void {
    if (__DEV__) {
      console.debug('[analytics]', event);
    }
  }

  reset(): void {
    if (__DEV__) {
      console.debug('[analytics] reset');
    }
  }
}

/** PostHog's default US-region cloud ingestion host — see `@wordfall/analytics`'s `PostHogTransportOptions.host` doc comment for why this exact value is the documented example. Only used as a fallback when `EXPO_PUBLIC_POSTHOG_HOST` isn't set; a self-hosted or EU-region deployment overrides it via that env var. */
const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com';

/**
 * M3-8 wiring: constructs the real PostHog transport when
 * `EXPO_PUBLIC_POSTHOG_KEY` is set at build time, else returns the
 * `NoopAnalytics` above unchanged — every existing dev/CI/store build
 * without the key stays exactly as network-silent as before this task (the
 * M3 global constraint: "analytics transports are no-ops when their key env
 * var is absent"). Reads `process.env` fresh on every call (not cached at
 * module scope), matching `buildServices()`'s own `EXPO_PUBLIC_E2E` seam.
 *
 * `storage`: the composition root's OWN already-constructed `MmkvKeyValue`
 * instance — the same one `recent`/`stats`/`settings` share — passed in
 * rather than built here. `@wordfall/analytics`'s own keys
 * (`analytics:install-id:v1`, `analytics:queue:v1`, `analytics:queue-cursor:v1`)
 * are namespaced distinctly from `recent-words:`/`stats:`/`settings:v1`, so
 * sharing one store is safe — the same convention `IdbKeyValue`'s doc
 * comment documents on the web side.
 *
 * `isOnline: () => true` — deliberately NOT wired to any real connectivity
 * signal. The brief calls for "no new dependency for connectivity" on
 * mobile, ruling out `@react-native-community/netinfo`/`expo-network` for
 * this. `PostHogTransport.send()` already attempts a real `fetch()` per
 * event and treats a network failure exactly like an `isOnline() === false`
 * skip — both just return `false`, leaving the event queued for the next
 * trigger (`queue.ts`'s "no internal retry loop, caller re-triggers on the
 * next opportunity" contract). So `isOnline: () => true` simply means every
 * trigger genuinely attempts the network and lets a real failure do the
 * gating `isOnline()` would otherwise have pre-empted — exactly as correct
 * as a real connectivity check, since neither one confirms delivery before
 * the fetch itself does.
 *
 * `generateId` (the Hermes `crypto.randomUUID` landmine, M3-5 review): lazily
 * `require()`s `expo-crypto` — never at module load, the same discipline
 * `src/lib/sound.ts`/`src/lib/haptics.ts` use for their own native modules —
 * and calls its `Crypto.randomUUID()`, a REAL natively-backed uuid
 * generator, instead of letting `createPostHogTransport` fall back to its
 * default (the global `crypto.randomUUID`). Hermes (React Native's JS
 * engine) very likely does NOT implement the global `crypto.randomUUID` —
 * Hermes targets the ECMAScript spec, not the separate WHATWG Crypto spec
 * browsers/Node ship `crypto.randomUUID` as part of — and
 * `PostHogTransport.schedule()`'s fire-and-forget `.catch(() => undefined)`
 * would silently swallow the resulting TypeError, so mobile analytics would
 * never send a single event with no visible error anywhere (see
 * `@wordfall/analytics`'s `install-id.ts` doc comment for the full
 * derivation). A jest suite (`test/analytics.test.ts`) can't prove Hermes's
 * actual runtime behavior — jest runs this file on Node, not Hermes, and
 * says so honestly rather than claiming otherwise — but the injected
 * expo-crypto path makes the question moot regardless of what Hermes does
 * or doesn't provide, which is what that test actually asserts.
 */
export function createAnalytics(storage: KeyValue): Analytics {
  const apiKey = process.env.EXPO_PUBLIC_POSTHOG_KEY;
  if (!apiKey) {
    return new NoopAnalytics();
  }

  return createPostHogTransport({
    apiKey,
    host: process.env.EXPO_PUBLIC_POSTHOG_HOST ?? DEFAULT_POSTHOG_HOST,
    // Detached reference, not `fetch.bind(...)` — see
    // `ApiContentRepository`'s own doc comment (and this composition root's
    // identical `fetch` usage) on why a bound *method* call is exactly what
    // trips a real `fetch` implementation's receiver brand-check.
    fetchFn: fetch,
    storage,
    isOnline: () => true,
    generateId: () => (require('expo-crypto') as typeof import('expo-crypto')).randomUUID(),
  });
}
