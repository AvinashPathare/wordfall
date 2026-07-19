import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { StyleSheet, View } from 'react-native';
import { renderRouter, screen, waitFor } from 'expo-router/testing-library';
// `userEvent` isn't re-exported as a runtime value by
// expo-router/testing-library (only re-exported at the type level via
// `export type *`) — imported directly from @testing-library/react-native
// instead, same as test/splash.test.tsx's own documented workaround.
import { userEvent } from '@testing-library/react-native';
import { ServicesProvider } from '../src/lib/services';
import type { Services } from '../src/lib/services';
import Play from '../app/play/[categoryId]';
import { buildStubServices, FakeAnalytics } from './fixtures';

// Play only needs markRoundCompleted from this module — mocked the same way
// apps/web/test/play-screen.test.tsx and this app's own splash.test.tsx mock
// it, so tests control exactly when it's considered "called" without
// touching a real (or fallback in-memory) MmkvKeyValue.
jest.mock('../src/lib/returning', () => ({
  markRoundCompleted: jest.fn(),
  hasCompletedRound: jest.fn(),
}));

import { markRoundCompleted } from '../src/lib/returning';

const mockedMarkRoundCompleted = jest.mocked(markRoundCompleted);

// buildStubServices() (test/fixtures.ts, shared with H1/H2) always seeds
// exactly one category ("cat-alpha", color #113355) with exactly one word
// ("ALPHA", hint "clue-alpha") — enough to exercise every Play behavior
// below without this test file needing its own snapshot builder.
const VALID_CATEGORY_ID = 'cat-alpha';
const CATEGORY_COLOR = '#113355';
const ANSWER = 'ALPHA';

function flattenStyle(style: unknown): Record<string, unknown> {
  return (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;
}

/**
 * Renders the REAL `app/play/[categoryId].tsx` route (not a hand-rolled
 * stand-in) through `expo-router/testing-library`'s `renderRouter()`, using
 * a synthetic in-memory route map (`{'play/[categoryId]': ..., categories:
 * ...}`) rather than the real `./app` directory — this app's own
 * `_layout.tsx` composition root wraps everything in
 * `GestureHandlerRootView`/`SafeAreaProvider`/a real `buildServices()`
 * stack (already exercised end-to-end by test/composition-root.test.ts);
 * Play's OWN concerns (real `useGameRound`, guess flow, unknown-category
 * redirect, abandon-on-unmount, markRoundCompleted, the e2e-answer seam)
 * don't need any of that, so a stub `<ServicesProvider>` + a minimal
 * `/categories` fallback route (mirroring apps/web/test/play-screen.test.tsx's
 * `createMemoryRouter` harness) keeps this file focused and fast. This is
 * still a REAL in-memory router with a REAL dynamic `:categoryId` segment
 * (`renderRouter`'s synthetic map keys are parsed with the same
 * `getRoutes()` logic as real filenames — see expo-router's own
 * `testing-library/context-stubs.js`), not a mocked `useLocalSearchParams()`.
 *
 * Two `expo-router/testing-library` rough edges apply here, same as
 * test/splash.test.tsx and test/composition-root.test.ts (see their file
 * comments for the full explanation): `renderRouter()`'s return value must
 * be awaited before `screen` is safe to use, and it leaves fake timers
 * installed afterward (`afterEach(() => jest.useRealTimers())` below).
 */
async function renderPlay(categoryId: string, services: Services = buildStubServices()) {
  const rendered = await renderRouter(
    {
      'play/[categoryId]': () => (
        <ServicesProvider services={services}>
          <Play />
        </ServicesProvider>
      ),
      categories: () => <View testID="categories-screen" />,
    },
    { initialUrl: `/play/${categoryId}` }
  );
  return { rendered, services };
}

async function guessViaKeyboard(letter: string) {
  const user = userEvent.setup();
  await user.press(screen.getByRole('button', { name: new RegExp(`^Letter ${letter} —`) }));
}

describe('Play screen', () => {
  afterEach(() => {
    // renderRouter() unconditionally calls jest.useFakeTimers() and never
    // restores real timers itself — see test/splash.test.tsx's file comment
    // for the upstream issue (expo/expo#46864) this works around.
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('renders the board, keyboard, hearts, and hint line for a started round', async () => {
    await renderPlay(VALID_CATEGORY_ID);

    const groups = await screen.findAllByTestId('word-group');
    expect(groups).toHaveLength(1); // "ALPHA" is a single word/group

    expect(screen.getByTestId('keyboard')).toBeOnTheScreen();
    expect(screen.getByRole('img', { name: '6 of 6 lives remaining' })).toBeOnTheScreen();
    expect(screen.getByText('Hint: clue-alpha')).toBeOnTheScreen();
  });

  it('guessing via the on-screen keyboard flows to guess()', async () => {
    await renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    await guessViaKeyboard('A');

    expect(await screen.findByRole('button', { name: 'Letter A — correct' })).toBeOnTheScreen();
  });

  it('livesLeft drives LivesHearts: a wrong guess drains one filled heart', async () => {
    await renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    expect(screen.getByRole('img', { name: '6 of 6 lives remaining' })).toBeOnTheScreen();

    await guessViaKeyboard('Z'); // not in ALPHA

    expect(await screen.findByRole('img', { name: '5 of 6 lives remaining' })).toBeOnTheScreen();
  });

  it('redirects to /categories for an unknown :categoryId', async () => {
    await renderPlay('does-not-exist');

    expect(await screen.findByTestId('categories-screen')).toBeOnTheScreen();
  });

  // M3-1 fix-pack: `.catch` fallbacks-to-defaults sweep (final review of
  // Workstream H) — a rejected `repo.getCategories()` falls back to `[]`,
  // which routes into the SAME existing "no matching category" redirect
  // above (an empty list can never `.some()`-match any `categoryId`), rather
  // than a new error UI.
  it('a rejected repo.getCategories() falls back to [] and routes into the existing unknown-category redirect', async () => {
    const services = buildStubServices();
    jest.spyOn(services.repo, 'getCategories').mockRejectedValue(new Error('network unavailable'));

    await renderPlay(VALID_CATEGORY_ID, services);

    expect(await screen.findByTestId('categories-screen')).toBeOnTheScreen();
  });

  it('applies the opened category color as an accent (category hue resolved via repo.getCategories())', async () => {
    await renderPlay(VALID_CATEGORY_ID);

    const accent = await screen.findByTestId('category-accent');
    await waitFor(() => {
      expect(flattenStyle(accent.props.style).backgroundColor).toBe(CATEGORY_COLOR);
    });
  });

  it('unmounting mid-round calls abandon(), firing round_end "abandoned"', async () => {
    const { rendered, services } = await renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    await rendered.unmount();

    const analytics = services.analytics as FakeAnalytics;
    expect(analytics.events).toContainEqual(expect.objectContaining({ name: 'round_end', result: 'abandoned' }));
  });

  it('calls markRoundCompleted() once the round reaches "won"', async () => {
    await renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    // ALPHA's unique letters are A, L, P, H.
    for (const letter of ['A', 'L', 'P', 'H']) {
      await guessViaKeyboard(letter);
    }

    await waitFor(() => expect(mockedMarkRoundCompleted).toHaveBeenCalledTimes(1));
  });

  describe('e2e-answer seam (EXPO_PUBLIC_E2E)', () => {
    const originalE2E = process.env.EXPO_PUBLIC_E2E;

    // DELIBERATELY no jest.resetModules() here, despite
    // test/composition-root.test.ts's "E2E rand seam" using it for the
    // analogous buildServices() case: `process.env.EXPO_PUBLIC_E2E` is read
    // inline inside Play's render body (not memoized at module scope, and
    // verified — same as composition-root's finding — that no Metro/babel
    // env-inlining happens under babel-jest here), so a plain set/unset per
    // test with its own fresh renderRouter() mount already proves both
    // directions. Empirically confirmed resetModules() is actively HARMFUL
    // here (not just unnecessary): `expo-router/testing-library`'s
    // `renderRouter()` transitively pulls in `react-native-safe-area-context`/
    // `react-reconciler`/etc. at this file's top-level static imports —
    // resetting the module registry mid-file makes any module required
    // *after* the reset bind to a *fresh* `react` instance (per this file's
    // own `jest.config.js` `moduleNameMapper`) while those already-imported
    // modules keep their original captured reference — reproducing the
    // exact "two React instances" class of bug this task's mandatory first
    // fix exists to prevent, self-inflicted this time. Reverted after
    // hitting `TypeError: Cannot read properties of null (reading
    // 'useMemo')` inside SafeAreaView with resetModules() in place.
    afterEach(() => {
      if (originalE2E === undefined) {
        delete process.env.EXPO_PUBLIC_E2E;
      } else {
        process.env.EXPO_PUBLIC_E2E = originalE2E;
      }
    });

    it('does not render testID="e2e-answer" when EXPO_PUBLIC_E2E is unset', async () => {
      delete process.env.EXPO_PUBLIC_E2E;

      await renderPlay(VALID_CATEGORY_ID);
      await screen.findAllByTestId('word-group');

      expect(screen.queryByTestId('e2e-answer')).toBeNull();
    });

    it('renders testID="e2e-answer" with the round answer — invisible (height 0/opacity 0) but NOT display:none — only when EXPO_PUBLIC_E2E === "1"', async () => {
      process.env.EXPO_PUBLIC_E2E = '1';

      await renderPlay(VALID_CATEGORY_ID);
      await screen.findAllByTestId('word-group');

      const answer = screen.getByTestId('e2e-answer');
      expect(answer).toHaveTextContent(ANSWER);

      const style = flattenStyle(answer.props.style);
      expect(style.height).toBe(0);
      expect(style.opacity).toBe(0);
      expect(style.display).not.toBe('none');
    });
  });
});
