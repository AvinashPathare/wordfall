import { defineConfig, mergeConfig } from 'vitest/config';
import baseConfig from '@wordfall/config/vitest-preset';

export default mergeConfig(baseConfig, defineConfig({
  // E1: `next-auth`'s top-level entry statically imports `next/server`
  // (`next-auth/lib/env.js`, for its `NextRequest` re-export), and Next.js's
  // own `package.json` ships no `exports` map for that subpath — it relies
  // entirely on Next's webpack/turbopack build pipeline to resolve it, which
  // doesn't exist in a plain Vitest run. Vitest normally hands `node_modules`
  // packages straight to Node's native ESM loader (bypassing Vite's more
  // lenient bundler-style resolution), so that import fails outside of
  // `next dev`/`next build` with `ERR_MODULE_NOT_FOUND`. Forcing `next-auth`
  // (and its `@auth/core` dependency) through Vite's own resolver instead —
  // via `server.deps.inline` — combined with an explicit alias for the one
  // extensionless subpath Next.js doesn't export properly, fixes this so
  // `test/auth-providers.test.ts` can import `src/server/auth.ts` (which
  // imports the real `next-auth` package) directly, rather than needing a
  // parallel, next-auth-free reimplementation of provider gating just to
  // keep it testable.
  resolve: {
    alias: {
      'next/server': 'next/server.js',
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Each test file boots its own fresh PGlite WASM instance (createTestDb).
    // Under an uncached parallel `turbo run test` the default worker count
    // makes those instances contend for CPU until createTestDb() times out —
    // the recurring "cms flake" ledgered across Workstreams E–M3 (final M3
    // review C.14 ruling: cap workers HERE, in the package, so the fix
    // travels into every invocation context; a turbo-wide throttle would
    // slow the whole matrix for a cms-specific contention).
    maxWorkers: 2,
    server: {
      deps: {
        inline: ['next-auth', '@auth/core'],
      },
    },
    coverage: {
      include: ['src/**', 'drizzle/**'],
    },
  },
}));
