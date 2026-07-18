import { defineConfig, mergeConfig } from 'vitest/config';
import baseConfig from '@wordfall/config/vitest-preset';

export default mergeConfig(baseConfig, defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      include: ['src/**'],
      thresholds: {
        lines: 95,
        functions: 95,
        branches: 95,
        statements: 95,
      },
    },
  },
}));
