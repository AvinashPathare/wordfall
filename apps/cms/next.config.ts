import type { NextConfig } from 'next';

// ADR 0001: workspace packages ship raw TS; every consumed @wordfall/*
// package must be listed here so Next.js transpiles it. Extend this array
// as D2/D3/E1/E7 pull in more workspace packages. @wordfall/word-board and
// @wordfall/game-core (E7, F-CMS-06 preview) are both raw TS too —
// @wordfall/game-core has no CSS, but still needs transpiling for the same
// "ship raw TS, host bundler compiles it" reason as every other entry here.
const nextConfig: NextConfig = {
  transpilePackages: [
    '@wordfall/content-schema',
    '@wordfall/tooling',
    '@wordfall/design-tokens',
    '@wordfall/game-core',
    '@wordfall/word-board',
  ],
  // The E1 Playwright harness (`playwright.config.ts`) drives `next dev` via
  // `127.0.0.1` explicitly (not `localhost`) — without this, Next.js's
  // dev-only cross-origin protection blocks its own HMR websocket requests
  // from that origin (harmless to tests, but noisy in e2e output).
  allowedDevOrigins: ['127.0.0.1'],
};

export default nextConfig;
