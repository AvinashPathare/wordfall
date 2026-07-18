import { defineConfig, mergeConfig } from 'vitest/config';
import baseConfig from '@wordfall/config/vitest-preset';

export default mergeConfig(baseConfig, defineConfig({
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['./test/setup.ts'],
    coverage: {
      include: ['src/**'],
    },
  },
}));
