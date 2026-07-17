import { mergeConfig } from 'vitest/config';

import preset from './vitest-preset';

// Rule tests (`rules/*.test.cjs`) exercise ESLint's RuleTester, which itself is a
// CommonJS module. Vitest's package is ESM-only and refuses `require('vitest')`
// from a `.cjs` file, so those tests rely on Vitest's injected globals
// (`describe`/`it`/`expect`) instead of importing them. `globals` is enabled only
// for this package, not via the shared preset other packages consume.
export default mergeConfig(preset, {
  test: {
    globals: true,
  },
});
