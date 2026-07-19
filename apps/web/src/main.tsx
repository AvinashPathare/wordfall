import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import {
  ApiContentRepository,
  IdbKeyValue,
  IdbSnapshotStore,
  KeyValueRecentWordsStore,
  KeyValueSettingsStore,
  KeyValueStatsStore,
  parseSnapshot,
} from '@wordfall/content-client';
// JSON import of the committed seed pack (D8 plan) — resolveJsonModule is on
// (apps/web/tsconfig.json) and Vite handles JSON imports natively.
import seedJson from '@wordfall/content-client/seed/seed.json';
import { ServicesProvider, type Services } from './app/services';
import { ContentSync } from './app/sync';
import { router } from './app/router';
import { createAnalytics } from './lib/analytics';
import { applyReduceMotionOverride } from './lib/motion';
import './styles/global.css';

// The bundled seed must validate exactly like any snapshot the real content
// service could ever serve — a broken committed seed is a build-breaking bug,
// never something to fail silently on (dev *and* CI both catch this).
const seed = parseSnapshot(seedJson);
if (!seed) {
  throw new Error(
    'main: bundled seed (@wordfall/content-client/seed/seed.json) failed schema validation — the committed seed is broken'
  );
}

const contentBaseUrl = import.meta.env.VITE_CONTENT_BASE_URL ?? '';
// Passed as a plain (unbound) reference, not `fetch.bind(window)`: see
// ApiContentRepository's own doc comment on why it dispatches via a detached
// call — binding it here would be redundant and, per that comment, calling
// it as a bound *method* is exactly the case that trips a real browser's
// receiver brand-check.
const repo = new ApiContentRepository(contentBaseUrl, fetch, new IdbSnapshotStore(), seed);
// One shared IdbKeyValue database (its own doc comment: "RecentWordsStore
// and StatsStore share one IdbKeyValue instance... but stay isolated from
// each other via their own key prefixes") — settings joins them here under
// its own fixed key (`settings:v1`, KeyValueSettingsStore), never colliding
// with `recent-words:*`/`stats:*`.
const keyValue = new IdbKeyValue();
const settings = new KeyValueSettingsStore(keyValue);

const services: Services = {
  repo,
  recent: new KeyValueRecentWordsStore(keyValue),
  stats: new KeyValueStatsStore(keyValue),
  settings,
  // M3-8: real PostHog transport when VITE_POSTHOG_KEY is set, else the
  // existing NoopAnalytics — see createAnalytics's own doc comment
  // (src/lib/analytics.ts) for the full wiring rationale.
  analytics: createAnalytics(keyValue),
};

// G6/M3-4 boot-seed (mirrors apps/mobile/app/_layout.tsx's identical step):
// apply a persisted reduce-motion override immediately at startup, so a
// previously-saved override takes effect without the user having to visit
// Settings first. Fire-and-forget by design — motion defaults to the OS
// `prefers-reduced-motion` preference (styles/global.css) until this
// resolves, and a rejected read just leaves that OS-only default in place.
void settings
  .get()
  .then((s) => applyReduceMotionOverride(s.reduceMotionOverride))
  .catch(() => {});

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('main: #root element not found in index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <ServicesProvider services={services}>
      {/* Mounted once here (not per-screen): starts the launch sync during
          Splash without blocking its render (F-SPL-02 / F-SYNC-03). */}
      <ContentSync />
      <RouterProvider router={router} />
    </ServicesProvider>
  </StrictMode>
);
