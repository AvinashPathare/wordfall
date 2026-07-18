import { describe, expect, it, jest, beforeEach } from '@jest/globals';
import { render, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import type {
  Category,
  ContentRepository,
  ContentSnapshot,
  SyncResult,
} from '@wordfall/content-client';
import {
  KeyValueRecentWordsStore,
  KeyValueStatsStore,
  MemoryKeyValue,
  SeedContentRepository,
} from '@wordfall/content-client';
import { KeyValueSettingsStore, ServicesProvider, type Services } from '../src/lib/services';
import { FakeAnalytics } from './fixtures';
import Categories from '../app/categories';

/**
 * `app/categories.tsx` only ever calls `useRouter()` from `expo-router` (no
 * `<Stack.Screen>`, no other expo-router export) — the settings-gear entry
 * and per-tile navigation are both plain `router.push(...)` calls. Mocking
 * just `useRouter` (rather than going through `expo-router/testing-library`'s
 * `renderRouter()`, the pattern H1's report documents for router-touching
 * screens) is a deliberate deviation, made for two reasons specific to this
 * screen:
 *  1. Unlike Splash (which needed to prove real push-vs-replace/back
 *     semantics), this screen's nav contract is fully captured by "the right
 *     path string was pushed" — a spy assertion proves that precisely.
 *  2. The FlatList `numColumns` re-key requirement (RN: "Changing numColumns
 *     on the fly is not supported... change the key prop") needs a plain
 *     `rerender()` with a live-mutated `useWindowDimensions()` mock to
 *     actually exercise a resize on an already-mounted tree; `renderRouter()`
 *     wraps a real `<ExpoRoot>` whose element isn't reconstructable from
 *     outside the package to hand back into `rerender()`, so a plain
 *     `@testing-library/react-native` `render()` is what makes that provable
 *     at all.
 */
jest.mock('expo-router', () => ({
  useRouter: jest.fn(),
}));
import { useRouter } from 'expo-router';
const mockedUseRouter = jest.mocked(useRouter);

/**
 * `react-native`'s own `index.js` exposes `useWindowDimensions` via a lazy
 * getter (`get useWindowDimensions() { return require('./Libraries/
 * Utilities/useWindowDimensions').default; }`), like most of its exports.
 * Mocking the whole `'react-native'` module (`jest.requireActual` + spread)
 * was tried first and rejected: spreading the module object eagerly
 * evaluates every one of those getters, including ones that reach into
 * native modules jest-expo doesn't mock (`DevMenu`, deprecated `Clipboard`),
 * which throws `TurboModuleRegistry.getEnforcing(...): 'DevMenu' could not
 * be found` before a single test even runs. Mocking only the concrete
 * submodule the getter delegates to avoids touching any other `react-native`
 * export (`FlatList`, `Pressable`, `View`, `Text`, `StyleSheet`, ... all stay
 * real) and needs no shared jest config change.
 */
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));
// `react-native`'s own type declarations only cover its public `'react-
// native'` entry point, not this internal submodule path. A `declare
// module 'react-native/Libraries/.../useWindowDimensions'` ambient
// declaration was tried first and rejected: TS treats any `declare module`
// whose specifier already resolves on disk (even to an untyped `.js` file)
// as an "augmentation" (TS2665), which requires an existing declaration to
// augment — there isn't one. `require()` sidesteps module-resolution typing
// entirely (returns `any`), then the real shape is restored with a cast.
const useWindowDimensions: () => import('react-native').ScaledSize =
  require('react-native/Libraries/Utilities/useWindowDimensions').default;
const mockedUseWindowDimensions = jest.mocked(useWindowDimensions);

function dims(width: number): ReturnType<typeof useWindowDimensions> {
  return { width, height: 800, scale: 1, fontScale: 1 };
}

// Synthetic fixture data (no dictionary words, no real seed category
// names/colors) — mirrors apps/web/test/categories.test.tsx exactly, plus
// this platform's `settings` store field.
function buildSnapshot(overrides?: Partial<ContentSnapshot>): ContentSnapshot {
  return {
    schemaVersion: '1.0',
    contentVersion: 3,
    publishedAt: '2026-07-01T00:00:00Z',
    config: { maxWrong: 6 },
    categories: [
      { id: 'animals', name: 'Critter Set', emoji: '🐾', color: '#224466', order: 1, enabled: true, locale: 'en' },
      { id: 'orbit', name: 'Orbit Set', emoji: '🪐', color: '#663322', order: 2, enabled: true, locale: 'en' },
    ],
    words: [
      { id: 'w-a-1', categoryId: 'animals', text: 'FOX', hint: 'clue-fox', difficulty: 'easy', enabled: true },
      { id: 'w-o-1', categoryId: 'orbit', text: 'MOON', hint: 'clue-moon', difficulty: 'easy', enabled: true },
    ],
    ...overrides,
  };
}

function buildServices(repo: ContentRepository): Services {
  const keyValue = new MemoryKeyValue();
  return {
    repo,
    recent: new KeyValueRecentWordsStore(keyValue),
    stats: new KeyValueStatsStore(keyValue),
    settings: new KeyValueSettingsStore(keyValue),
    analytics: new FakeAnalytics(),
  };
}

/** A repo whose reads never resolve — keeps `useCategories` pinned in `loading` for the life of the test. */
function buildPendingRepo(): ContentRepository {
  return {
    getSnapshot: () => new Promise<ContentSnapshot>(() => {}),
    getCategories: () => new Promise<Category[]>(() => {}),
    getWords: () => Promise.resolve([]),
    sync: () => new Promise<SyncResult>(() => {}),
  };
}

/**
 * Fails the first `getCategories()` read (→ `useCategories` state 'error'),
 * then succeeds on every subsequent read. Tracks `sync()` calls so the retry
 * test can assert the hook's real `retry()` semantics (re-sync before
 * re-read — see packages/game-hooks/src/use-categories.ts). Ported from
 * apps/web/test/categories.test.tsx's identical helper.
 */
function buildFailFirstRepo(snapshot: ContentSnapshot): ContentRepository & { syncCalls: number } {
  let reads = 0;
  const repo = {
    syncCalls: 0,
    async getSnapshot() {
      return snapshot;
    },
    async getCategories() {
      reads += 1;
      if (reads === 1) {
        throw new Error('simulated read failure');
      }
      return snapshot.categories;
    },
    async getWords() {
      return [];
    },
    async sync(): Promise<SyncResult> {
      repo.syncCalls += 1;
      return { result: 'not-modified', latencyMs: 1 };
    },
  };
  return repo;
}

/**
 * `@testing-library/react-native@14`'s `render`/`rerender` are both async
 * (they return `Promise<...>`, per `dist/render.d.ts`) — unlike older RNTL
 * majors, so every call site here must `await` them or `screen` queries fail
 * with "`render` function has not been called" (the render hadn't actually
 * committed yet). Mirrors the exact class of gotcha H1's report documents for
 * `expo-router/testing-library`'s own `renderRouter()` (also secretly async
 * despite its `.d.ts`), just one level up the stack in this RNTL version.
 *
 * This version also has no `UNSAFE_getByType` (a v12-era API, removed since
 * RNTL rebuilt on the `test-renderer` engine — confirmed empirically, not
 * present anywhere in `dist/`) — the FlatList's `numColumns` prop is instead
 * read directly off the `testID="categories-grid"` element every render
 * already exposes for the grid queries above.
 */
async function renderCategories(repo: ContentRepository, push = jest.fn()) {
  mockedUseRouter.mockReturnValue({ push } as unknown as ReturnType<typeof useRouter>);
  const utils = await render(
    <ServicesProvider services={buildServices(repo)}>
      <Categories />
    </ServicesProvider>
  );
  return { push, ...utils };
}

describe('Categories', () => {
  beforeEach(() => {
    mockedUseWindowDimensions.mockReturnValue(dims(375));
  });

  it('loading: renders 6 SkeletonTiles inside the grid', async () => {
    await renderCategories(buildPendingRepo());

    const grid = screen.getByTestId('categories-grid');
    // `SkeletonTile` is deliberately hidden from accessibility
    // (`importantForAccessibility="no-hide-descendants"`, decorative) —
    // RNTL's queries exclude accessibility-hidden elements by default
    // (unlike DOM testing-library's `getByTestId`, which isn't
    // accessibility-tree-filtered; apps/web's equivalent test needs no such
    // option), so `includeHiddenElements` is required here to find them.
    expect(within(grid).getAllByTestId('skeleton-tile', { includeHiddenElements: true })).toHaveLength(6);
  });

  it("error: renders ErrorState with a Retry button; pressing it re-invokes the hook's retry() (repo.sync() re-called), then shows tiles", async () => {
    const repo = buildFailFirstRepo(buildSnapshot());
    const user = userEvent.setup();

    await renderCategories(repo);

    const retryButton = await screen.findByRole('button', { name: /retry/i });
    expect(repo.syncCalls).toBe(0);

    await user.press(retryButton);

    await waitFor(() => expect(within(screen.getByTestId('categories-grid')).getAllByRole('button')).toHaveLength(2));
    expect(repo.syncCalls).toBe(1);
  });

  it('empty: renders EmptyState friendly copy', async () => {
    const repo = new SeedContentRepository(buildSnapshot({ categories: [], words: [] }));

    await renderCategories(repo);

    await screen.findByText(/no categories/i);
    expect(screen.queryByTestId('categories-grid')).toBeNull();
  });

  it('ready: renders one tile per category with a hue accent style from category.color, ≥44pt hit target, and pressing one navigates to /play/:categoryId', async () => {
    const repo = new SeedContentRepository(buildSnapshot());
    const user = userEvent.setup();
    const push = jest.fn();

    await renderCategories(repo, push);

    await waitFor(() => expect(within(screen.getByTestId('categories-grid')).getAllByRole('button')).toHaveLength(2));

    const animalsTile = screen.getByRole('button', { name: /critter set/i });
    const flatStyle = Object.assign({}, ...[animalsTile.props.style].flat());
    expect(flatStyle.borderColor).toBe('#224466');
    expect(flatStyle.minHeight).toBeGreaterThanOrEqual(44);

    await user.press(animalsTile);

    expect(push).toHaveBeenCalledWith('/play/animals');
  });

  it('settings gear in the header navigates to /settings', async () => {
    const repo = new SeedContentRepository(buildSnapshot());
    const user = userEvent.setup();
    const push = jest.fn();

    await renderCategories(repo, push);

    const gearButton = await screen.findByRole('button', { name: /settings/i });
    await user.press(gearButton);

    expect(push).toHaveBeenCalledWith('/settings');
  });

  describe('responsive column count (RN: numColumns changes require a FlatList key change)', () => {
    /**
     * `numColumns` is a FlatList-level React prop, consumed internally to
     * chunk `data` into rows — it's never forwarded onto any host/native
     * element's own props (confirmed empirically: `getByTestId('categories-
     * grid').props` reflects the underlying `RCTScrollView` host node, whose
     * props naturally don't include it). `@testing-library/react-native@14`
     * also has no `UNSAFE_getByType` (a v12-era API; this version is built on
     * the `test-renderer` package instead of `react-test-renderer`, and no
     * equivalent exists in it). So `numColumns` is verified the only way
     * left: structurally, by counting how many cells FlatList actually
     * grouped into each rendered row. `TestInstance.queryAll` (the raw
     * `test-renderer` API, unlike RNTL's own accessibility-aware query
     * layer) walks every node regardless of `importantForAccessibility` /
     * `accessibilityElementsHidden` — confirmed empirically — so this sees
     * the (deliberately hidden) SkeletonTile cells fine without needing
     * `includeHiddenElements`. Using the loading state's fixed 6 skeletons
     * (rather than the ready state's 2-category fixture) so both 2 and 3
     * columns divide evenly into a distinct, unambiguous row count (3 rows
     * vs. 2 rows) — 2 real categories can't tell 2-column and 3-column
     * layouts apart (both fit in a single row either way).
     */
    function countRows(grid: ReturnType<typeof screen.getByTestId>): number {
      return grid.queryAll(
        (instance) =>
          instance.children.length > 0 &&
          instance.children.every((child) => typeof child !== 'string' && child.props?.testID === 'skeleton-tile')
      ).length;
    }

    it('uses 2 columns under 600pt width and re-keys to 3 columns at/over 600pt without throwing', async () => {
      const services = buildServices(buildPendingRepo());
      mockedUseRouter.mockReturnValue({ push: jest.fn() } as unknown as ReturnType<typeof useRouter>);
      mockedUseWindowDimensions.mockReturnValue(dims(375));

      const { rerender } = await render(
        <ServicesProvider services={services}>
          <Categories />
        </ServicesProvider>
      );

      expect(countRows(screen.getByTestId('categories-grid'))).toBe(3); // 6 skeletons / 2 columns

      mockedUseWindowDimensions.mockReturnValue(dims(768));
      // The assertion IS the regression test: RN's FlatList throws
      // "Changing numColumns on the fly is not supported" from
      // `componentDidUpdate` if the `key` prop doesn't change alongside
      // `numColumns` — this `rerender()` (a real update to the already-
      // mounted tree, not a fresh mount) is what would surface that.
      await rerender(
        <ServicesProvider services={services}>
          <Categories />
        </ServicesProvider>
      );

      expect(countRows(screen.getByTestId('categories-grid'))).toBe(2); // 6 skeletons / 3 columns
    });

    it('uses 3 columns at exactly 600pt width (boundary is inclusive on the wide side)', async () => {
      mockedUseWindowDimensions.mockReturnValue(dims(600));

      await renderCategories(buildPendingRepo());

      expect(countRows(screen.getByTestId('categories-grid'))).toBe(2); // 6 skeletons / 3 columns
    });
  });
});
