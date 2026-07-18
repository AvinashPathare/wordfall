import { defineConfig, mergeConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import baseConfig from '@wordfall/config/vitest-preset';

export default mergeConfig(
  baseConfig,
  defineConfig({
    plugins: [react()],
    server: {
      // Content service origin in dev — the app itself always fetches from
      // its own origin (VITE_CONTENT_BASE_URL defaults to ''), so this proxy
      // is what makes that same-origin fetch actually reach a running
      // content service locally.
      proxy: {
        '/v1': 'http://localhost:3000',
      },
    },
    test: {
      environment: 'jsdom',
      include: ['test/**/*.test.{ts,tsx}'],
      setupFiles: ['./test/setup.ts'],
      coverage: {
        include: ['src/**'],
      },
    },
  })
);
