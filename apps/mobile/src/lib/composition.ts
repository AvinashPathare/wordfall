import {
  ApiContentRepository,
  KeyValueRecentWordsStore,
  KeyValueStatsStore,
  MmkvKeyValue,
  MmkvSnapshotStore,
  type ContentSnapshot,
} from '@wordfall/content-client';
import { createMmkvLike } from './storage';
import { createAnalytics } from './analytics';
import { KeyValueSettingsStore, type Services } from './services';

/**
 * The composition root's dependency wiring, extracted out of `app/_layout.tsx`
 * so it can be exercised directly by `test/composition-root.test.ts` without
 * needing to render a component through expo-router's Stack — `_layout.tsx`
 * calls this once at module scope (`const services = buildServices(seed);`)
 * and otherwise is unchanged.
 *
 * `seed` is a parameter (not read from an outer module-scope `const`
 * directly) so its non-null narrowing from `_layout.tsx`'s `if (!seed)
 * throw` check survives into this function — TypeScript's control-flow
 * narrowing of an outer `const` doesn't carry into a separately-defined
 * function body, only into the arguments at its call site.
 */
export function buildServices(seed: ContentSnapshot): Services {
  const mmkv = createMmkvLike();
  const keyValue = new MmkvKeyValue(mmkv);
  const contentBaseUrl = process.env.EXPO_PUBLIC_CONTENT_BASE_URL ?? '';
  // Passed as a plain (unbound) reference, not `fetch.bind(...)`: see
  // ApiContentRepository's own doc comment
  // (packages/content-client/src/api-repository.ts) on why it dispatches via
  // a detached call — binding here would be redundant, and calling it as a
  // bound *method* is exactly the case that trips a real `fetch`
  // implementation's receiver brand-check. Verified safe for this exact
  // pattern in Workstream G (apps/web/src/main.tsx uses the same call).
  const repo = new ApiContentRepository(contentBaseUrl, fetch, new MmkvSnapshotStore(mmkv), seed);

  const services: Services = {
    repo,
    recent: new KeyValueRecentWordsStore(keyValue),
    stats: new KeyValueStatsStore(keyValue),
    settings: new KeyValueSettingsStore(keyValue),
    // M3-8: real PostHog transport when EXPO_PUBLIC_POSTHOG_KEY is set,
    // else the existing NoopAnalytics — see createAnalytics's own doc
    // comment (src/lib/analytics.ts) for the full wiring rationale.
    analytics: createAnalytics(keyValue),
  };

  // E2E seam (H global constraints — "active ONLY when
  // process.env.EXPO_PUBLIC_E2E === '1'; store/production builds never set
  // it"): `services.rand` stays `undefined` otherwise, so
  // `useGameRound`/`useHint` fall back to their own real `Math.random`.
  if (process.env.EXPO_PUBLIC_E2E === '1') {
    services.rand = () => 0;
  }

  return services;
}
