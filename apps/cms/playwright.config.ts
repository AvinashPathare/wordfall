import { defineConfig, devices } from '@playwright/test';
import { E2E_DATABASE_URL } from './e2e/helpers/db-server';

/**
 * E1 Playwright harness (plan Task E1 interfaces: "E2E harness contract for
 * later tasks"). NOT part of the root `turbo run lint typecheck test` gate
 * (plan Global Constraint) — invoked directly via `pnpm --filter @wordfall/cms
 * e2e`, and by its own CI job (`.github/workflows/ci.yml`).
 *
 * A fixed local port (not 3000, to avoid colliding with a developer's own
 * `pnpm dev`) serving a `next dev` instance whose `DATABASE_URL` points at
 * the PGlite-socket server `globalSetup` boots — see `e2e/global-setup.ts`
 * and `e2e/helpers/db-server.ts` for the DB side of this.
 */
const PORT = 3100;
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  // Deterministic over fast: one shared `next dev` server and one shared
  // PGlite DB back this whole run, so tests run sequentially rather than
  // racing each other against that shared state.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
  },
  // E6: split into two projects, `publish-flow` depending on `core`, so
  // `e2e/publish-flow.spec.ts` always runs LAST. Every other spec's helpers
  // (e.g. `createCategoryAndOpenWords` in `words.spec.ts`/`import.spec.ts`)
  // assume the LIVE `categories` table stays empty for their own category's
  // "Words" link to be the only one on the page — true for every spec until
  // E6, since nothing before it ever calls a real publish. `publish-flow.spec.ts`
  // is the one E2E scenario that DOES publish for real (that's the point of
  // it — the M2-gate rehearsal), which makes its category permanently live
  // and therefore visible to every OTHER editor's `/categories` board for
  // the rest of this run. Running it last (via `dependencies`, Playwright's
  // native cross-project ordering — not a filename hack, since the spec's
  // name is fixed by the plan) means that pollution can never reach a spec
  // that assumed a pristine table.
  projects: [
    {
      name: 'core',
      testIgnore: '**/publish-flow.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'publish-flow',
      testMatch: '**/publish-flow.spec.ts',
      dependencies: ['core'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `pnpm exec next dev -p ${PORT}`,
    // `/login` rather than `/` — there is no page at the bare root, and
    // Playwright's readiness probe only treats a response under 400 as
    // "the server is up," so it would otherwise poll until its timeout
    // against a route that 404s forever.
    url: `${BASE_URL}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: E2E_DATABASE_URL,
      AUTH_DEV_LOGIN: '1',
      // Local-only, never-deployed signing key for this ephemeral e2e run —
      // not a real secret (plan local-first constraint: "no cloud
      // credentials in any task").
      AUTH_SECRET: 'e2e-test-secret-not-for-production',
      // Explicitly unset (rather than inheriting a developer's shell env) so
      // Google is never accidentally configured during e2e — every scenario
      // here goes through the dev login provider only.
      AUTH_GOOGLE_ID: '',
      AUTH_GOOGLE_SECRET: '',
      ADMIN_EMAILS: '',
    },
  },
});
