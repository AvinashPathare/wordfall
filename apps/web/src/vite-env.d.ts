/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public, read-only base URL for the content service. Default `''` (same-origin) — never a secret (§ global constraints). */
  readonly VITE_CONTENT_BASE_URL?: string;
  /** '1' arms e2e-only test seams (e.g. the play screen's `data-answer` attribute). Never set in production builds. */
  readonly VITE_E2E?: string;
  /** PostHog project API key (M3-8). A public, per-project identifier — not a secret (§ global constraints: "env-var NAMES only"). Unset ⇒ `createAnalytics` returns the existing no-op; see `src/lib/analytics.ts`. */
  readonly VITE_POSTHOG_KEY?: string;
  /** PostHog ingestion host (M3-8), e.g. `https://us.i.posthog.com`. Defaults when unset — see `src/lib/analytics.ts`. */
  readonly VITE_POSTHOG_HOST?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
