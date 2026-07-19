import { defineConfig, mergeConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import baseConfig from '@wordfall/config/vitest-preset';

export default mergeConfig(
  baseConfig,
  defineConfig({
    resolve: {
      // M3-8 (react alignment): @wordfall/game-hooks pins its own `react`
      // devDependency to exactly 19.2.3 (matching apps/mobile's Expo SDK 57
      // requirement — see apps/mobile/jest.config.js's comment for the full
      // derivation), which no longer satisfies apps/web's own `^19.2.7`. pnpm
      // can no longer collapse both into one physical `node_modules/react`
      // directory, so a bare `import ... from 'react'` inside game-hooks'
      // OWN source (packages/game-hooks/src/*.ts) resolves — via plain
      // Node-style upward directory walk from that file's real location —
      // to game-hooks' own nested copy (19.2.3), a different physical
      // instance than the react@19.2.7 apps/web's own code and react-dom
      // resolve to. Two live React instances in one render tree is exactly
      // the "Cannot read properties of null (reading 'useState')" crash
      // (React's hook dispatcher lives on the react package's internal
      // module state, so react-dom and the component calling the hook must
      // share ONE physical react module). `resolve.dedupe` is Vite's
      // documented fix for precisely this shape of monorepo duplicate-copy
      // problem: every resolution of these specifiers, from any importer, is
      // forced to the single copy Vite resolves from the project root,
      // regardless of what a nested workspace package's own node_modules
      // contains. This is the Vite-side analogue of the Jest
      // `moduleNameMapper` pin already in apps/mobile/jest.config.js and of
      // Metro's own convergent resolver (see that file's verified note) —
      // three different tools, each needing its own mechanism for the same
      // single-instance guarantee.
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    },
    plugins: [
      react(),
      // G5: installable offline PWA. `registerType: 'autoUpdate'` — no
      // update-available prompt, the SW just activates and takes over
      // (`skipWaiting`/`clientsClaim`) as soon as a new build is precached,
      // which is also what makes `navigator.serviceWorker.ready` resolve
      // with an *active* worker on a plain first visit (see
      // `e2e/offline-round.spec.ts`).
      //
      // `workbox.globPatterns` precaches every built asset the shell needs
      // to boot fully offline — JS/CSS bundles, the `@fontsource` woff2
      // files, and the manifest/icons themselves — via `generateSW`'s
      // default precache-then-serve-from-cache strategy.
      // `navigateFallback: 'index.html'` is what lets any client-side route
      // (`/categories`, `/play/:categoryId`) load offline: an offline
      // navigation to any of those paths that isn't itself a precached URL
      // falls back to the cached shell, and React Router takes it from
      // there. `navigateFallbackDenylist` excludes `/v1/*` from that
      // fallback — deliberately: `/v1/content` must reach the network (and
      // fail there when offline) rather than resolve to the SPA shell's
      // `index.html`, which would make `fetch('/v1/content')` "succeed"
      // with HTML that then fails JSON parsing instead of failing cleanly
      // with a network error. There is NO `runtimeCaching` entry for
      // `/v1/content` either, for the same reason from the other
      // direction — the IndexedDB seed/sync layer (`ApiContentRepository`,
      // `useContentSync`) already owns offline content, and a SW-level
      // cache for that response would be a second, competing source of
      // truth for the exact same data.
      VitePWA({
        registerType: 'autoUpdate',
        // `'inline'` rather than the `'auto'` default: the (tiny)
        // registration snippet is inlined straight into `index.html`
        // instead of adding a separate `<script src="/registerSW.js">`
        // request — strictly fewer `<head>` requests for no downside. NOTE:
        // this alone does not close the Lighthouse `interactive` budget gap
        // documented in the G5 report — that gap was isolated (by A/B
        // testing every `injectRegister` mode plus a `fetchpriority` hint)
        // to the mandatory `<link rel="manifest">` tag itself, not to the
        // registration script.
        injectRegister: 'inline',
        includeAssets: ['icon.svg'],
        manifest: {
          name: 'Wordfall',
          short_name: 'Wordfall',
          theme_color: '#20132B',
          background_color: '#20132B',
          display: 'standalone',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,woff2,svg,png,webmanifest}'],
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/v1\//],
        },
      }),
    ],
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
