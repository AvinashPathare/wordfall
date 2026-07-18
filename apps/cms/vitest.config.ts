import { defineConfig, mergeConfig } from 'vitest/config';
import baseConfig from '@wordfall/config/vitest-preset';

export default mergeConfig(baseConfig, defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      include: ['src/**', 'drizzle/**'],
    },
  },
}));
