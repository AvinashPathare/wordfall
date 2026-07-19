import { describe, expect, it, jest, beforeEach, afterEach } from '@jest/globals';
import { View } from 'react-native';
import { renderRouter, screen, waitFor, testRouter } from 'expo-router/testing-library';
// `userEvent` isn't re-exported as a runtime value by expo-router/testing-library
// (only re-exported at the type level via `export type *`) — imported directly
// from @testing-library/react-native instead.
import { userEvent } from '@testing-library/react-native';
import { ServicesProvider } from '../src/lib/services';
import Index from '../app/index';
import { buildStubServices } from './fixtures';

/**
 * Uses `expo-router/testing-library`'s `renderRouter()` + `testRouter` —
 * expo-router's own official testing utilities (bundled with the package
 * itself, wired through jest-expo's preset — no extra jest config needed).
 * This is the pattern documented for expo-router under jest-expo: it spins
 * up a REAL in-memory router (not a mocked `useRouter()`), so navigation
 * assertions exercise actual history semantics — in particular, proving a
 * PUSH (not a REPLACE) by checking `canGoBack()` and then actually
 * navigating back, rather than just spying on which router method got
 * called. Mirrors apps/web/test/splash.test.tsx's structure/coverage
 * (adapted from react-router's `createMemoryRouter` to expo-router's
 * `renderRouter`).
 *
 * Two rough edges in this expo-router version's testing-library, worked
 * around below (kept local to this file, not patched upstream):
 *  - `renderRouter()`'s own .d.ts types it as returning `Result`
 *    synchronously, but the actual implementation calls RNTL's (async)
 *    `render()` without awaiting it, so the return value must itself be
 *    awaited before `screen`/`testRouter` are safe to use.
 *  - `testRouter.back(path)`'s optional post-navigation assertion
 *    (`expect(screen).toHavePathnameWithParams(path)`) targets the shared
 *    `screen` singleton, but only `renderRouter()`'s own return value is
 *    ever augmented with `getPathnameWithParams` — `screen` itself never is
 *    — so passing `path` throws. Called with no `path` argument below;
 *    the resulting screen content is asserted directly instead.
 */

// Splash's returning-player check goes through `hasCompletedRound()` —
// mocked here so each test controls it directly, rather than needing a real
// (or fallback in-memory) MmkvKeyValue just to flip one boolean.
jest.mock('../src/lib/returning', () => ({
  hasCompletedRound: jest.fn(),
  markRoundCompleted: jest.fn(),
}));

import { hasCompletedRound } from '../src/lib/returning';

const mockedHasCompletedRound = jest.mocked(hasCompletedRound);

async function renderSplash() {
  return renderRouter(
    {
      index: () => (
        <ServicesProvider services={buildStubServices()}>
          <Index />
        </ServicesProvider>
      ),
      categories: () => <View testID="categories-screen" />,
    },
    { initialUrl: '/' }
  );
}

describe('Splash', () => {
  beforeEach(() => {
    mockedHasCompletedRound.mockReset();
  });

  // `renderRouter()` unconditionally calls `jest.useFakeTimers()` on every
  // invocation (see expo-router's build/testing-library/index.js — a
  // workaround for https://github.com/expo/expo/issues/46864) but never
  // restores real timers itself, which otherwise bleeds into whichever test
  // runs next.
  afterEach(() => {
    jest.useRealTimers();
  });

  it('first-time player: renders brand + Play button, and pressing Play navigates to /categories', async () => {
    mockedHasCompletedRound.mockResolvedValue(false);
    const user = userEvent.setup();

    await renderSplash();

    expect(await screen.findByRole('header', { name: /wordfall/i })).toBeOnTheScreen();
    const playButton = screen.getByRole('button', { name: /play/i });

    await user.press(playButton);

    await waitFor(() => expect(screen.getByTestId('categories-screen')).toBeOnTheScreen());
  });

  it('has an accessible Play button at least 44pt tall', async () => {
    mockedHasCompletedRound.mockResolvedValue(false);

    await renderSplash();

    const playButton = await screen.findByRole('button', { name: /play/i });
    const flatStyle = Object.assign({}, ...[playButton.props.style].flat());

    expect(flatStyle.minHeight).toBeGreaterThanOrEqual(44);
    expect(flatStyle.minWidth).toBeGreaterThanOrEqual(44);
  });

  // M3-1 fix-pack: `.catch` fallbacks-to-defaults sweep (final review of
  // Workstream H) — a rejected `hasCompletedRound()` is treated as "not
  // returning", the same first-time-player rendering `mockResolvedValue(false)`
  // already exercises above, rather than leaving the app permanently unable
  // to resolve this check.
  it('a rejected hasCompletedRound() is treated as false — first-time-player Splash renders, no navigation', async () => {
    mockedHasCompletedRound.mockRejectedValue(new Error('storage unavailable'));

    await renderSplash();

    expect(await screen.findByRole('header', { name: /wordfall/i })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /play/i })).toBeOnTheScreen();
    expect(screen.queryByTestId('categories-screen')).toBeNull();
  });

  // Runs last deliberately: `testRouter.back()`'s real history navigation
  // leaves a stray scheduled `Immediate` behind (see the `afterEach` above)
  // that can otherwise corrupt whichever `renderRouter()` call comes next
  // within this same test file (a documented-upstream-flakiness class of
  // issue, not specific to this app's code) — ordering this test last means
  // there is no "next" render for it to affect.
  it('returning player: hasCompletedRound() resolving true pushes to /categories, so back returns to Splash (F-SPL-03)', async () => {
    mockedHasCompletedRound.mockResolvedValue(true);

    await renderSplash();

    await waitFor(() => expect(screen.getByTestId('categories-screen')).toBeOnTheScreen());

    // A PUSH (not a REPLACE) navigation is what leaves the previous entry
    // reachable — confirmed directly by checking history can go back, then
    // actually navigating back and landing on Splash again.
    expect(testRouter.canGoBack()).toBe(true);

    testRouter.back();

    await waitFor(() => expect(screen.getByRole('header', { name: /wordfall/i })).toBeOnTheScreen());
  });
});
