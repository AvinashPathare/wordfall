// `_layout.tsx` wraps everything in `<GestureHandlerRootView>`; the native
// module it installs isn't available under Jest, so gesture-handler ships
// its own jest setup (the package's documented pattern) that mocks it.
import 'react-native-gesture-handler/jestSetup';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { renderRouter, screen } from 'expo-router/testing-library';
import {
  ApiContentRepository,
  KeyValueRecentWordsStore,
  KeyValueStatsStore,
  type ContentSnapshot,
} from '@wordfall/content-client';
import { NoopAnalytics } from '../src/lib/analytics';
import { KeyValueSettingsStore } from '../src/lib/services';
import { buildServices } from '../src/lib/composition';
import type { buildServices as BuildServices } from '../src/lib/composition';

// `<SafeAreaProvider>` (also wrapped by `_layout.tsx`) needs an initial
// frame/insets measurement to render its children at all — under Jest there
// is no real layout pass to ever produce one, so without this its subtree
// (everything, including the real Splash screen the render test below
// asserts on) silently renders empty rather than throwing. This is
// react-native-safe-area-context's own documented jest mock for exactly
// this — re-exposed as named exports (its own default export shape doesn't
// survive Babel's named-import interop the way `_layout.tsx`'s
// `import { SafeAreaProvider } from 'react-native-safe-area-context'` needs).
jest.mock('react-native-safe-area-context', () => {
  const mock = require('react-native-safe-area-context/jest/mock').default as Record<string, unknown>;
  return { __esModule: true, ...mock };
});

// `@wordfall/game-hooks` resolves its OWN `react` from its own
// node_modules (react@19.2.7, its devDependency) — different from
// apps/mobile's own pinned `react@19.2.3` (Expo SDK 57's required version).
// That's two separate React module instances under Jest's Node-style
// resolution (Metro's bundler resolution for the real app dedupes to one).
// Rendering `<ContentSync/>` for real would call `useContentSync`'s hooks
// against the wrong React instance ("Invalid hook call... more than one
// copy of React") — a pre-existing, cross-workspace dependency-graph
// mismatch, not a defect in this composition root, and out of this test's
// scope to fix. Mocked here so this render test proves what `_layout.tsx`
// itself owns; `useContentSync`'s own behavior is `@wordfall/game-hooks`'s
// own tested contract (packages/game-hooks/test/use-content-sync.test.ts).
jest.mock('@wordfall/game-hooks', () => ({ useContentSync: jest.fn() }));

/**
 * `app/_layout.tsx`'s composition root does real work at module-evaluation
 * time (Step 3): `parseSnapshot(seedJson)` + the loud throw if it fails,
 * then `buildServices(seed)` (extracted to `src/lib/composition.ts` in this
 * review fix, purely for testability — `_layout.tsx` now just imports and
 * calls it; nothing about what it does changed) constructing the real
 * `ApiContentRepository`/`MmkvSnapshotStore`/`MmkvKeyValue`/
 * `KeyValueSettingsStore` stack over a real `createMmkvLike()`. None of
 * that is exercised by storage.test.ts (tests `createMmkvLike()` directly,
 * standalone, always through an explicit `jest.doMock('react-native-mmkv',
 * ...)`), motion.test.ts, or splash.test.tsx (renders `app/index.tsx` under
 * a synthetic in-memory route map + a stubbed `<ServicesProvider>` — see its
 * own file comment — never through the real `_layout.tsx` at all). `expo
 * export` (the H1 Metro/pnpm spike, and the `mobile-export` CI job) only
 * proves the module *bundles*, not that it runs without throwing, let alone
 * that it renders anything.
 *
 * REVIEW FIX (this file previously only `require()`d `app/_layout` — never
 * rendered anything — and its comment's explanation for the one dev warning
 * it silenced was wrong). Two things changed:
 *
 * 1. The render test below actually renders the real app, through the real
 *    `_layout.tsx`, via `expo-router/testing-library`'s `renderRouter()`
 *    pointed at the real `./app` directory (not a synthetic route map, so
 *    `_layout.tsx` itself — the actual `RootLayout` export, gesture-handler/
 *    safe-area wrappers, `ServicesProvider`, `<ContentSync/>`, `<Stack/>`,
 *    all of it — is what's under test, then routes into the real Splash
 *    screen).
 *
 * 2. The comment's claim ("react-native-mmkv@4.3.2's `createMMKV()` checks
 *    `JEST_WORKER_ID` and returns its own built-in mock without throwing")
 *    is true of that package's *source* in isolation, but empirically WRONG
 *    for what actually happens when this app's `createMmkvLike()` calls it,
 *    in this monorepo's exact installed dependency graph — verified by
 *    direct experiment, not assumed:
 *    `require('react-native-mmkv')` itself throws under Jest, before
 *    `createMMKV()`'s `JEST_WORKER_ID` check is ever reached. Its
 *    `lib/getMMKVFactory.js` imports `react-native-nitro-modules` at module
 *    scope, and THAT package's `NativeNitroModules.ts` unconditionally calls
 *    `TurboModuleRegistry.getEnforcing('NitroModules')` as a top-level
 *    module side effect (not inside any function) — which throws a
 *    `ModuleNotFoundError` under Jest, since no native binary registers that
 *    TurboModule here. So it's `createMmkvLike()`'s OWN `catch` block — the
 *    real (non-mocked) in-memory fallback this app ships, not
 *    react-native-mmkv's internal test mock — that actually runs below,
 *    logging one real dev warning (silenced, not asserted on here — that
 *    warning is already asserted on directly by storage.test.ts's own
 *    `jest.doMock`-driven "fallback path" scenarios, which simulate this
 *    exact real-world outcome deliberately rather than relying on it).
 */
describe('app/_layout composition root: render', () => {
  afterEach(() => {
    // `renderRouter()` unconditionally calls `jest.useFakeTimers()` on every
    // invocation and never restores real timers itself (see
    // test/splash.test.tsx's own file comment for the upstream issue this
    // works around) — restored here since this is the only `describe` block
    // in this file that calls `renderRouter()`.
    jest.useRealTimers();
  });

  it('renders the real composition root end-to-end (seed parse + buildServices + full provider/navigation tree) without throwing, reaching the real Splash screen', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await renderRouter('./app', { initialUrl: '/' });

    // Real content, reached through the real seed-parsed + buildServices()-
    // wired composition root, all the way down through `ServicesProvider`
    // to the real Splash screen — not a stub/mock render (contrast
    // splash.test.tsx, which renders `Index` directly under a stub
    // `ServicesProvider`, never through `_layout.tsx`).
    expect(await screen.findByRole('header', { name: /wordfall/i })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /play/i })).toBeOnTheScreen();

    warnSpy.mockRestore();
  });
});

describe('buildServices()', () => {
  const seed: ContentSnapshot = {
    schemaVersion: '1.0',
    contentVersion: 1,
    publishedAt: '2026-07-01T00:00:00Z',
    config: { maxWrong: 6 },
    categories: [],
    words: [],
  };

  it('wires the full, correctly-typed stack: repo/recent/stats/settings/analytics all present and contract-shaped', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const services = buildServices(seed);

    // Wired to the real concrete classes (not just some ad hoc
    // structurally-similar object) — proves buildServices() actually
    // constructs the frozen-contract stack it's documented to.
    expect(services.repo).toBeInstanceOf(ApiContentRepository);
    expect(services.recent).toBeInstanceOf(KeyValueRecentWordsStore);
    expect(services.stats).toBeInstanceOf(KeyValueStatsStore);
    expect(services.settings).toBeInstanceOf(KeyValueSettingsStore);
    expect(services.analytics).toBeInstanceOf(NoopAnalytics);

    // Contract-shaped: every method each store's own interface (§3.3/§3.4)
    // promises is actually present on what got wired in.
    expect(typeof services.repo.getSnapshot).toBe('function');
    expect(typeof services.repo.getCategories).toBe('function');
    expect(typeof services.repo.getWords).toBe('function');
    expect(typeof services.repo.sync).toBe('function');
    expect(typeof services.recent.get).toBe('function');
    expect(typeof services.recent.push).toBe('function');
    expect(typeof services.stats.get).toBe('function');
    expect(typeof services.stats.record).toBe('function');
    expect(typeof services.stats.resetAll).toBe('function');
    expect(typeof services.settings.get).toBe('function');
    expect(typeof services.settings.set).toBe('function');
    expect(typeof services.analytics.track).toBe('function');
    expect(typeof services.analytics.reset).toBe('function');

    warnSpy.mockRestore();
  });

  /**
   * The E2E seam (H global constraints: "active ONLY when
   * `process.env.EXPO_PUBLIC_E2E === '1'`; store/production builds never
   * set it"). `jest.resetModules()` + `jest.isolateModules()` re-`require()`
   * `composition.ts` fresh for each scenario — the same defensive pattern
   * storage.test.ts's `loadStorageModule()` already uses for this exact
   * class of "module behavior branches on `process.env`" test — even though
   * `buildServices()` itself re-reads `process.env.EXPO_PUBLIC_E2E` fresh on
   * every *call* (verified empirically: no Metro/babel env-inlining happens
   * under `babel-jest` here, only in real Expo bundles), so a bare
   * `require()` without resetting would also work today. Isolating modules
   * anyway costs nothing and doesn't depend on that staying true.
   */
  describe('E2E rand seam', () => {
    const originalE2E = process.env.EXPO_PUBLIC_E2E;

    beforeEach(() => {
      jest.resetModules();
    });

    afterEach(() => {
      if (originalE2E === undefined) {
        delete process.env.EXPO_PUBLIC_E2E;
      } else {
        process.env.EXPO_PUBLIC_E2E = originalE2E;
      }
    });

    function buildServicesIsolated(): ReturnType<typeof BuildServices> {
      let result: ReturnType<typeof BuildServices> | undefined;
      jest.isolateModules(() => {
        const mod = require('../src/lib/composition') as { buildServices: typeof BuildServices };
        result = mod.buildServices(seed);
      });
      if (!result) {
        throw new Error('buildServicesIsolated: jest.isolateModules callback did not run synchronously');
      }
      return result;
    }

    it('EXPO_PUBLIC_E2E unset: services.rand is undefined, so useGameRound/useHint fall back to real Math.random', () => {
      delete process.env.EXPO_PUBLIC_E2E;
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

      expect(buildServicesIsolated().rand).toBeUndefined();

      warnSpy.mockRestore();
    });

    it("EXPO_PUBLIC_E2E === '' (empty string): still not the exact '1' match, so services.rand stays undefined", () => {
      process.env.EXPO_PUBLIC_E2E = '';
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

      expect(buildServicesIsolated().rand).toBeUndefined();

      warnSpy.mockRestore();
    });

    it("EXPO_PUBLIC_E2E === '1': services.rand is defined and deterministically returns 0 on every call", () => {
      process.env.EXPO_PUBLIC_E2E = '1';
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

      const { rand } = buildServicesIsolated();

      expect(rand).toBeDefined();
      expect(rand?.()).toBe(0);
      expect(rand?.()).toBe(0);

      warnSpy.mockRestore();
    });
  });
});
