import { defineConfig, devices } from '@playwright/test';

/**
 * G5 Playwright harness — the M2-gate airplane-mode rehearsal. Mirrors
 * `apps/cms/playwright.config.ts`'s style (single chromium project,
 * `workers: 1`, its own `webServer`), but against the BUILT app rather than
 * a dev server: `context.setOffline(true)` + a reload only proves anything
 * about the real service worker's precache when it's testing the actual
 * production `vite build` output, not Vite's dev-mode module graph.
 *
 * Port 4273 (not 5173, the `vite dev` default) so this never collides with a
 * developer's own `pnpm dev` running locally. The build itself happens in
 * the `e2e` npm script BEFORE Playwright starts (`VITE_E2E=1 vite build &&
 * playwright test`) — `VITE_E2E=1` is what makes `Play` render the
 * `data-answer` seam (apps/web/src/screens/Play.tsx) these specs read to
 * play deterministically. `webServer.command` below only runs `preview`
 * (never builds again), so this config never needs to know about VITE_E2E
 * itself.
 */
const PORT = 4273;
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    // NOT `pnpm run preview -- --port … --strictPort`: with this pnpm/vite
    // combination that extra `--` is forwarded to vite's CLI literally,
    // which then treats `--port`/`--strictPort` as positional args instead
    // of flags — vite silently falls back to 4173 (auto-incrementing past
    // it if occupied) and this health check hangs forever against the wrong
    // port. Dropping the `--` makes pnpm forward the flags directly.
    command: `pnpm run preview --port ${PORT} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
