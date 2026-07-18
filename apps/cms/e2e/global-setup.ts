import { startDbServer } from './helpers/db-server';

/**
 * Boots the PGlite-socket DB server (migrated, ready to accept postgres-js
 * connections) once, before Playwright starts `next dev` (see
 * `playwright.config.ts`'s `webServer`, which points `DATABASE_URL` at this
 * same server) or runs any test. Returning a function from `globalSetup` is
 * Playwright's documented pattern for pairing setup with teardown without
 * relying on module-level mutable state to survive between the two calls.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  const handle = await startDbServer();
  return async () => {
    await handle.stop();
  };
}
