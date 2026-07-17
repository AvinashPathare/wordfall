import { defineConfig } from 'vitest/config';

/**
 * Shared Vitest preset for Wordfall workspace packages. Packages re-export this
 * default (optionally merging package-specific overrides with `mergeConfig`).
 */
export default defineConfig({
  test: {
    environment: 'node',
    passWithNoTests: true,
    coverage: {
      provider: 'v8',
    },
  },
});
