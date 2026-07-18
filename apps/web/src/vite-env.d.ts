/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public, read-only base URL for the content service. Default `''` (same-origin) — never a secret (§ global constraints). */
  readonly VITE_CONTENT_BASE_URL?: string;
  /** '1' arms e2e-only test seams (e.g. the play screen's `data-answer` attribute). Never set in production builds. */
  readonly VITE_E2E?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
