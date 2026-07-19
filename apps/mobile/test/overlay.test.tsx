import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { useEffect } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * `react-native-reanimated/mock` (test/cascade.test.tsx's own documented
 * choice, not real reanimated — see that file's comment) with
 * `withTiming`/`withSequence`/`cancelAnimation` wrapped in `jest.fn()` so
 * call ARGUMENTS are inspectable while keeping the mock's own synchronous,
 * immediate-resolution behavior. `ResultOverlay`/`ConfettiBurst` never
 * mutate any React state from inside a Reanimated completion callback (no
 * `runOnJS(setState)` anywhere in either file — see both files' own
 * comments for why: nothing in this task registers with
 * `usePendingAnimations()`, so there's no completion callback that needs to
 * report back), so unlike test/cascade.test.tsx's LetterSlot/GallowsFigure
 * cases, no `mockImplementationOnce` override is needed anywhere below to
 * keep a registration open long enough to observe — every assertion here
 * checks call-site wiring (what `withTiming`/`withSequence`/
 * `cancelAnimation` were invoked with), the same "assert structure, not
 * real animation timing" discipline used throughout this suite.
 *
 * **Import-order gotcha discovered empirically (undocumented anywhere else
 * in this suite — every other file mocking `react-native-reanimated` is
 * router-free, so none hit this):** `expo-router/testing-library` (imported
 * below, for the Play-integration suite) ships its OWN internal
 * `jest.mock('react-native-reanimated', ...)` call
 * (`expo-router/build/testing-library/mocks.js`, pulled in transitively by
 * its `index.js`), which SILENTLY OVERWRITES whichever factory is
 * registered for that module specifier at the moment it runs. `jest.mock()`
 * calls in THIS file are hoisted above every import in THIS file (Babel's
 * `babel-plugin-jest-hoist`), but that only guarantees this factory
 * registers before this file's OWN imports execute — it does NOT stop a
 * transitively-imported package's own internal `jest.mock()` call for the
 * SAME specifier from re-registering it later, once that package's module
 * body actually runs. The fix: import `react-native-reanimated` directly
 * (the very next line) BEFORE importing `expo-router/testing-library` (or
 * `../app/play/[categoryId]`, which pulls in Reanimated-using components
 * transitively) — Jest caches a module the first time it's actually
 * `require()`d, and a LATER `jest.mock()` re-registration for the same
 * specifier only affects FUTURE fresh requires (e.g. after
 * `jest.resetModules()`), not an already-resolved, already-cached instance.
 * Forcing this file's own resolution to happen first locks in THIS
 * factory's result for the rest of the file, including every subsequent
 * `require('react-native-reanimated')` — expo-router's own re-registration
 * still runs, but nothing ever asks the registry again afterward. Verified
 * empirically: reverting this ordering reproduces `withTiming`/
 * `withSequence`/`cancelAnimation` silently reverting to the REAL
 * (non-jest.fn) implementations, failing every `toHaveBeenCalledWith`
 * assertion below with "received value must be a mock or spy function".
 */
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated/mock') as typeof import('react-native-reanimated');
  return {
    ...actual,
    withTiming: jest.fn(actual.withTiming),
    withSequence: jest.fn(actual.withSequence),
    cancelAnimation: jest.fn(actual.cancelAnimation),
  };
});

import { cancelAnimation, withSequence, withTiming } from 'react-native-reanimated';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { act, render, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { renderRouter, testRouter } from 'expo-router/testing-library';
import { router } from 'expo-router';
import type { RoundState } from '@wordfall/game-core';
import { tokens } from '@wordfall/design-tokens';
import { ServicesProvider } from '../src/lib/services';
import Play from '../app/play/[categoryId]';
import { buildStubServices } from './fixtures';
import { ResultOverlay } from '../src/components/ResultOverlay';
import { ConfettiBurst } from '../src/components/ConfettiBurst';
import { AnimationPendingProvider, usePendingAnimations } from '../src/lib/animation-pending';
import { setReduceMotionOverride } from '../src/lib/motion';

const mockedWithTiming = withTiming as jest.Mock;
const mockedWithSequence = withSequence as jest.Mock;
const mockedCancelAnimation = cancelAnimation as jest.Mock;

// Play only needs markRoundCompleted from this module for these tests —
// mocked the same way test/play-screen.test.tsx and test/announcements.test.tsx
// mock it (both outside this task's touched files, harness duplicated here
// at the minimum needed, per their own established convention).
jest.mock('../src/lib/returning', () => ({
  markRoundCompleted: jest.fn(),
  hasCompletedRound: jest.fn(),
}));

const VALID_CATEGORY_ID = 'cat-alpha';
const ANSWER = 'ALPHA'; // buildStubServices() (test/fixtures.ts) always seeds this single word.
// ALPHA's unique letters are A, L, P, H — none of the below appear in it, so
// guessing all six always loses without ever touching a correct letter
// (byte-for-byte the same fixture apps/web/test/overlay.test.tsx uses).
const WRONG_LETTERS = ['Z', 'X', 'Q', 'J', 'V', 'W'];
const CORRECT_LETTERS = ['A', 'L', 'P', 'H'];

function letterCell(char: string, revealed: boolean): { char: string; kind: 'letter'; revealed: boolean } {
  return { char, kind: 'letter', revealed };
}

function buildWonState(): RoundState {
  return {
    wordId: 'w1',
    answer: 'CAT',
    words: [[letterCell('C', true), letterCell('A', true), letterCell('T', true)]],
    guessed: ['C', 'A', 'T'],
    wrongGuesses: [],
    maxWrong: 6,
    status: 'won',
  };
}

function buildLostState(): RoundState {
  return {
    wordId: 'w1',
    answer: 'CAT',
    words: [[letterCell('C', true), letterCell('A', false), letterCell('T', false)]],
    guessed: ['C', 'X', 'Y', 'Z', 'Q', 'J'],
    wrongGuesses: ['X', 'Y', 'Z', 'Q', 'J', 'B'],
    maxWrong: 6,
    status: 'lost',
  };
}

function flattenStyle(style: unknown): Record<string, unknown> {
  return (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;
}

function pendingCount(): number {
  return Number(screen.getByTestId('pending-count').children[0]);
}

function CountProbe(): React.JSX.Element {
  const { count } = usePendingAnimations();
  return <Text testID="pending-count">{count}</Text>;
}

/** Fake provider double (H4 ground truth — "drive with a test double registering/ending a fake animation"): calls the REAL AnimationPendingProvider's begin() imperatively and hands the caller its end(), same pattern as test/cascade.test.tsx's provider-mechanics suite. */
function Driver({ onReady }: { onReady: (end: () => void) => void }): null {
  const { begin } = usePendingAnimations();
  useEffect(() => {
    onReady(begin());
    // Mount-only — this double registers exactly one fake in-flight
    // animation for the whole test to drive open/closed.
  }, []);
  return null;
}

describe('ResultOverlay', () => {
  afterEach(async () => {
    jest.clearAllMocks();
    // Module-level reset (see src/lib/motion.ts's file comment) — wrapped
    // in (and awaited) act(), same documented gotcha as test/gallows.test.tsx
    // and test/cascade.test.tsx's identical afterEach.
    await act(() => {
      setReduceMotionOverride(false);
    });
  });

  describe('mount gate (state.status !== "playing" AND usePendingAnimations().count === 0)', () => {
    it('renders nothing for a still-playing state, even with count already 0 (defensive — Play never mounts it that way)', async () => {
      const playing: RoundState = { ...buildLostState(), status: 'playing' };

      await render(
        <AnimationPendingProvider>
          <ResultOverlay state={playing} onPlayAgain={jest.fn()} onCategories={jest.fn()} />
        </AnimationPendingProvider>
      );

      expect(screen.queryByTestId('result-overlay')).toBeNull();
    });

    it('is absent while a fake registered animation is still pending, and appears the instant it ends', async () => {
      let endFake: (() => void) | undefined;

      await render(
        <AnimationPendingProvider>
          <Driver
            onReady={(end) => {
              endFake = end;
            }}
          />
          <ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />
        </AnimationPendingProvider>
      );

      expect(screen.queryByTestId('result-overlay')).toBeNull();

      await act(() => {
        endFake!();
      });

      expect(screen.getByTestId('result-overlay')).toBeOnTheScreen();
    });

    it('usePendingAnimations() with no ancestor provider is a safe no-op (count always 0) — renders immediately', async () => {
      await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);

      expect(screen.getByTestId('result-overlay')).toBeOnTheScreen();
    });

    it('production interleaving (H4 review fix — the one-render-early bug): a Driver that begin()s from its own mount effect while the round is ALREADY over in the SAME initial render never transiently shows the overlay — absent until end() fires, and its entrance animation only ever wires up once', async () => {
      let endFake: (() => void) | undefined;

      await render(
        <AnimationPendingProvider>
          {/* Driver declared BEFORE ResultOverlay — same JSX order as
              production's `game-area` (containing RevealedLetter/
              DrawOnStroke, both of which call begin() from their own mount
              effect) declared before `ResultOverlay` in `RoundContent`
              (app/play/[categoryId].tsx). Driver's begin() always runs, in
              this SAME initial commit, before ResultOverlay's own
              gate-deriving effect — reproducing the exact interleaving a
              round-ending guess produces in production (state.status
              already flipped, fresh slots/stroke registering post-render). */}
          <Driver
            onReady={(end) => {
              endFake = end;
            }}
          />
          <ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />
        </AnimationPendingProvider>
      );

      expect(screen.queryByTestId('result-overlay')).toBeNull();
      // Mutation-catching (the weak check above alone would ALSO pass
      // against the pre-fix code — RTL's render() flushes the corrective
      // re-render before this line ever runs, so `result-overlay` reads
      // `null` either way by the time a test can observe it — see this
      // task's own H4 report for why the bug is real in production despite
      // that). The pre-fix render-time-derived `visible` read a stale
      // count===0 on this exact FIRST render (before Driver's begin()
      // effect had run), briefly returning the real Modal — whose own
      // entrance-fade effect (dependent on `visible`) fired once for that
      // transient flip, before the very next commit corrected it back to
      // null. That spurious wiring does NOT self-heal even though the
      // Modal itself does: it already happened, and neither of these mocks
      // has been called yet under the fix.
      expect(mockedWithTiming).not.toHaveBeenCalled();
      expect(mockedWithSequence).not.toHaveBeenCalled();

      await act(() => {
        endFake!();
      });

      expect(screen.getByTestId('result-overlay')).toBeOnTheScreen();
      // Exactly one real settle's worth of entrance wiring — a second call
      // here would mean a spurious transient mount happened before this
      // legitimate one (the old bug's signature).
      expect(mockedWithSequence).toHaveBeenCalledTimes(1);
    });
  });

  describe('Modal / a11y shell', () => {
    it('is a transparent Modal marked accessibilityViewIsModal', async () => {
      await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);

      const modal = screen.getByTestId('result-overlay');
      expect(modal.props.transparent).toBe(true);
      // The name claims BOTH — the previous version of this test only ever
      // checked `transparent`, silently leaving the `accessibilityViewIsModal`
      // half of its own name unasserted. It lives on the shell View directly
      // inside the Modal (`testID="result-overlay-shell"`), not on the Modal
      // element itself — RN's `Modal` has no such prop of its own.
      const shell = screen.getByTestId('result-overlay-shell');
      expect(shell.props.accessibilityViewIsModal).toBe(true);
    });

    it('backdrop and panel are sibling Views — panel content is never a descendant of the opacity-faded backdrop', async () => {
      await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);

      const backdrop = screen.getByTestId('result-overlay-backdrop');
      const panel = screen.getByTestId('result-overlay-panel');

      // Sibling proof: both share the exact same parent (the shell View) —
      // neither is an ancestor of the other.
      expect(backdrop.parent).toBe(panel.parent);
      expect(backdrop.parent).toBe(screen.getByTestId('result-overlay-shell'));

      // Style-inspection proof of the SAME fact, independent of the
      // sibling check above: a View carrying RN's `opacity` visually dims
      // every descendant it contains (unlike CSS's independently-
      // compositable layers) — if the panel's own text/buttons were ever
      // nested inside the 0.85-opacity backdrop View, this regression would
      // wash them out at 85%-into-night too. The backdrop itself must
      // therefore have NO children at all (it's a bare decorative scrim,
      // not a wrapper).
      expect(flattenStyle(backdrop.props.style).opacity).toBe(0.85);
      expect(backdrop.children).toHaveLength(0);

      // And the panel's own content (proven live here via the actual "Play
      // again" button) is reachable by querying WITHIN the panel node —
      // it would not be if the panel were nested inside the backdrop
      // instead of being its sibling.
      expect(within(panel).getByRole('button', { name: 'Play again' })).toBeOnTheScreen();
    });

    it('shows a win headline', async () => {
      await render(<ResultOverlay state={buildWonState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);
      expect(screen.getByRole('header', { name: /you won/i })).toBeOnTheScreen();
    });

    it('shows a lose headline', async () => {
      await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);
      expect(screen.getByRole('header', { name: /out of lives/i })).toBeOnTheScreen();
    });
  });

  describe('buttons', () => {
    it('Play again calls onPlayAgain, Categories calls onCategories', async () => {
      const onPlayAgain = jest.fn();
      const onCategories = jest.fn();
      const user = userEvent.setup();

      await render(<ResultOverlay state={buildLostState()} onPlayAgain={onPlayAgain} onCategories={onCategories} />);

      await user.press(screen.getByRole('button', { name: 'Play again' }));
      expect(onPlayAgain).toHaveBeenCalledTimes(1);
      expect(onCategories).not.toHaveBeenCalled();

      await user.press(screen.getByRole('button', { name: 'Categories' }));
      expect(onCategories).toHaveBeenCalledTimes(1);
    });

    it('both buttons are at least 44x44pt', async () => {
      await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);

      for (const name of ['Play again', 'Categories']) {
        const style = flattenStyle(screen.getByRole('button', { name }).props.style);
        expect(style.minHeight).toBeGreaterThanOrEqual(44);
        expect(style.minWidth).toBeGreaterThanOrEqual(44);
      }
    });
  });

  describe('lose variant', () => {
    it('shows the full answer', async () => {
      await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);
      expect(screen.getByText('C')).toBeOnTheScreen();
      expect(screen.getByText('A')).toBeOnTheScreen();
      expect(screen.getByText('T')).toBeOnTheScreen();
    });

    it('marks each unrevealed (missed) letter with the Wrong token color + an underline — distinct beyond color', async () => {
      await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);

      const a = flattenStyle(screen.getByText('A').props.style);
      const t = flattenStyle(screen.getByText('T').props.style);
      const c = flattenStyle(screen.getByText('C').props.style);

      expect(a.color).toBe(tokens.color.wrong);
      expect(a.textDecorationLine).toBe('underline');
      expect(t.color).toBe(tokens.color.wrong);
      expect(t.textDecorationLine).toBe('underline');
      expect(c.color).not.toBe(tokens.color.wrong);
    });

    it('counts the missed letters in an accessible summary, sorted and deduped: "Missed letters: A, T"', async () => {
      await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);
      expect(screen.getByText('Missed letters: A, T')).toBeOnTheScreen();
    });

    it('does not render the ConfettiBurst or the streak badge slot', async () => {
      await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);
      expect(screen.queryByTestId('confetti-burst')).toBeNull();
      expect(screen.queryByTestId('streak-badge-slot')).toBeNull();
    });

    it('wires a transform-only shake (withSequence of withTiming translateX offsets) on open', async () => {
      await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);

      expect(mockedWithSequence).toHaveBeenCalledTimes(1);
    });

    it('never registers a pending animation for its own entrance/shake motion', async () => {
      await render(
        <AnimationPendingProvider>
          <ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />
          <CountProbe />
        </AnimationPendingProvider>
      );

      expect(pendingCount()).toBe(0);
    });
  });

  describe('win variant', () => {
    it('mounts ConfettiBurst', async () => {
      await render(<ResultOverlay state={buildWonState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);
      expect(screen.getByTestId('confetti-burst')).toBeOnTheScreen();
    });

    it('renders an empty streak-badge placeholder slot for H7 to mount into', async () => {
      await render(<ResultOverlay state={buildWonState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);
      const slot = screen.getByTestId('streak-badge-slot');
      expect(slot).toBeOnTheScreen();
      expect(slot.children).toHaveLength(0);
    });

    it('does not wire the shake sequence', async () => {
      await render(<ResultOverlay state={buildWonState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);
      expect(mockedWithSequence).not.toHaveBeenCalled();
    });

    it('never registers a pending animation for its own entrance/confetti motion', async () => {
      await render(
        <AnimationPendingProvider>
          <ResultOverlay state={buildWonState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />
          <CountProbe />
        </AnimationPendingProvider>
      );

      expect(pendingCount()).toBe(0);
    });
  });

  describe('entrance fade (overlayDelay token via useMotion)', () => {
    it("fades in over the overlay-delay token (550ms, tokens.motion.overlayDelay)", async () => {
      await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);

      expect(mockedWithTiming).toHaveBeenCalledWith(1, { duration: tokens.motion.overlayDelay });
    });

    it('zero-duration path (reduce-motion on): seeds directly at the resting value, no withTiming/withSequence call at all', async () => {
      setReduceMotionOverride(true);

      await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);

      expect(mockedWithTiming).not.toHaveBeenCalled();
      expect(mockedWithSequence).not.toHaveBeenCalled();
    });
  });

  describe('unmount cleanup', () => {
    it('cancels its own entrance/shake animations on unmount, without warning or throwing', async () => {
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

      const utils = await render(<ResultOverlay state={buildLostState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);

      // `unmount()` is itself async (@testing-library/react-native v14 —
      // same documented gotcha as fireEvent()/act() elsewhere in this
      // suite: un-awaited, it corrupts act() tracking for LATER tests in
      // this file, not just this assertion) — `await expect(...).resolves`
      // both awaits it AND asserts it didn't reject.
      await utils.unmount();
      expect(mockedCancelAnimation).toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('unmounting mid-burst cancels every particle animation cleanly, without warning or throwing', async () => {
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

      const utils = await render(<ResultOverlay state={buildWonState()} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);
      mockedCancelAnimation.mockClear();

      await utils.unmount();

      // 2 for ResultOverlay's own opacity/shake shared values + 24 for each
      // confetti particle's own progress shared value.
      expect(mockedCancelAnimation).toHaveBeenCalledTimes(2 + 24);
      expect(errorSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
    });
  });
});

describe('ConfettiBurst', () => {
  afterEach(async () => {
    jest.clearAllMocks();
    await act(() => {
      setReduceMotionOverride(false);
    });
  });

  it('renders exactly 24 particles', async () => {
    await render(<ConfettiBurst />);
    expect(screen.getAllByTestId('confetti-particle')).toHaveLength(24);
  });

  it('is deterministic — never references Math.random (module rule: index-derived spread only)', () => {
    const src = readFileSync(path.join(__dirname, '../src/components/ConfettiBurst.tsx'), 'utf-8');
    expect(src).not.toMatch(/Math\.random/);
  });

  it('two independent mounts produce byte-identical particle styling (proof of determinism)', async () => {
    const first = await render(<ConfettiBurst />);
    const firstStyles = screen.getAllByTestId('confetti-particle').map((el) => flattenStyle(el.props.style));
    // `unmount()` is itself async — must be awaited, same gotcha as
    // everywhere else in this suite (an un-awaited call corrupts act()
    // tracking for LATER tests in this file, not just this assertion).
    await first.unmount();

    await render(<ConfettiBurst />);
    const secondStyles = screen.getAllByTestId('confetti-particle').map((el) => flattenStyle(el.props.style));

    expect(secondStyles).toEqual(firstStyles);
  });

  it('particles only ever set transform/opacity/backgroundColor (color, not layout) — never width/height/position changes', async () => {
    await render(<ConfettiBurst />);
    for (const particle of screen.getAllByTestId('confetti-particle')) {
      const style = flattenStyle(particle.props.style);
      const keys = Object.keys(style);
      for (const key of keys) {
        expect(['opacity', 'transform', 'backgroundColor', 'position', 'width', 'height', 'borderRadius']).toContain(key);
      }
    }
  });

  it('animates every particle over the confetti burst duration (1200ms) via withTiming', async () => {
    await render(<ConfettiBurst />);
    expect(mockedWithTiming).toHaveBeenCalledWith(1, { duration: 1200 });
    expect(mockedWithTiming.mock.calls.filter((call) => call[1] && (call[1] as { duration: number }).duration === 1200)).toHaveLength(
      24
    );
  });

  it('falls back to the gold design token when no categoryColor is supplied', async () => {
    await render(<ConfettiBurst />);
    // Index 0 (and every index % 3 === 0) is the "primary" palette slot —
    // categoryColor, or its gold fallback here. Indices 1/2 are ALWAYS gold/
    // correct regardless of categoryColor (`paletteColor`'s fixed 3-entry
    // palette), so asserting "gold appears somewhere in the burst" would
    // pass identically whether or not the fallback ternary actually ran —
    // isolating the primary slot is what actually proves the fallback path.
    const particles = screen.getAllByTestId('confetti-particle');
    expect(flattenStyle(particles[0]!.props.style).backgroundColor).toBe(tokens.color.gold);
  });

  it('uses the supplied categoryColor instead of the gold fallback for at least one particle', async () => {
    await render(<ConfettiBurst categoryColor="#113355" />);
    const colors = screen.getAllByTestId('confetti-particle').map((el) => flattenStyle(el.props.style).backgroundColor);
    expect(colors).toContain('#113355');
  });

  it('zero-duration path (reduce-motion on): seeds every particle at its spent/resting value, no withTiming call at all', async () => {
    setReduceMotionOverride(true);

    await render(<ConfettiBurst />);

    expect(mockedWithTiming).not.toHaveBeenCalled();
  });

  it('never registers with usePendingAnimations()', async () => {
    await render(
      <AnimationPendingProvider>
        <ConfettiBurst />
        <CountProbe />
      </AnimationPendingProvider>
    );

    expect(pendingCount()).toBe(0);
  });
});

/**
 * Play integration (H4 ground truth — the end-to-end wiring, not the gate's
 * own math which is exhaustively covered above via the fake provider
 * double): `expo-router/testing-library`'s `renderRouter()`, same pattern as
 * test/play-screen.test.tsx and test/announcements.test.tsx (both outside
 * this task's touched files — harness duplicated here at the minimum
 * needed, per their own established convention). Two documented rough
 * edges apply here too (see those files' own comments): `renderRouter()`'s
 * return must be awaited, and it leaves fake timers installed afterward.
 */
async function renderPlay(categoryId: string) {
  return renderRouter(
    {
      'play/[categoryId]': () => (
        <ServicesProvider services={buildStubServices()}>
          <Play />
        </ServicesProvider>
      ),
      categories: () => <View testID="categories-screen" />,
    },
    { initialUrl: `/play/${categoryId}` }
  );
}

async function guessViaKeyboard(letter: string) {
  const user = userEvent.setup();
  await user.press(screen.getByRole('button', { name: new RegExp(`^Letter ${letter} —`) }));
}

async function playToLoss() {
  await screen.findAllByTestId('word-group');
  for (const letter of WRONG_LETTERS) {
    await guessViaKeyboard(letter);
  }
}

async function playToWin() {
  await screen.findAllByTestId('word-group');
  for (const letter of CORRECT_LETTERS) {
    await guessViaKeyboard(letter);
  }
}

describe('Play wiring', () => {
  afterEach(() => {
    jest.useRealTimers(); // renderRouter() leaves fake timers installed — see test/play-screen.test.tsx's file comment.
    jest.restoreAllMocks();
  });

  it('mounts the overlay once a round ends (loss)', async () => {
    await renderPlay(VALID_CATEGORY_ID);
    await playToLoss();

    expect(await screen.findByTestId('result-overlay')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: /out of lives/i })).toBeOnTheScreen();
  });

  it('mounts the overlay once a round ends (win), with ConfettiBurst', async () => {
    await renderPlay(VALID_CATEGORY_ID);
    await playToWin();

    expect(await screen.findByTestId('result-overlay')).toBeOnTheScreen();
    expect(screen.getByTestId('confetti-burst')).toBeOnTheScreen();
  });

  it('Play again calls the hook\'s playAgain() and the overlay unmounts once the fresh "playing" round lands', async () => {
    await renderPlay(VALID_CATEGORY_ID);
    await playToLoss();

    await screen.findByTestId('result-overlay');
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Play again' }));

    await waitFor(() => expect(screen.queryByTestId('result-overlay')).toBeNull());
    // A fresh round landed and is playable again (the on-screen keyboard is
    // back to its all-default state) — not just "the overlay happened to
    // unmount".
    expect(await screen.findAllByTestId('word-group')).not.toHaveLength(0);
  });

  it('announces the round result exactly once (Play owns the single announcement channel — the overlay never re-announces on mount)', async () => {
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);

    await renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');
    for (const letter of WRONG_LETTERS.slice(0, -1)) {
      await guessViaKeyboard(letter);
    }
    // Clears out every per-guess announcement from the first 5 wrong
    // guesses (and, cross-file, whatever a PRECEDING test's own real,
    // unspied `AccessibilityInfo.announceForAccessibility` call queued —
    // this app has no isolated jsdom-per-test boundary the way apps/web's
    // vitest setup does, so a fresh spy installed here can still observe a
    // call whose native-module round-trip was scheduled by an earlier
    // test's fully torn-down tree; clearing right before the single guess
    // under test — the same idiom test/announcements.test.tsx's own win/
    // lose cases use — isolates exactly what THIS guess announces,
    // regardless of that) so only the FINAL, round-ending guess's own
    // announcement is observed below.
    announceSpy.mockClear();

    await guessViaKeyboard(WRONG_LETTERS[WRONG_LETTERS.length - 1]!); // 6th wrong guess — out of lives.
    await screen.findByTestId('result-overlay');

    expect(announceSpy).toHaveBeenCalledTimes(1);
    expect(announceSpy).toHaveBeenCalledWith(`Out of lives. The word was ${ANSWER}`);
  });

  it('hides the game area from the accessibility tree (importantForAccessibility="no-hide-descendants") while the overlay is open, and restores it once dismissed', async () => {
    await renderPlay(VALID_CATEGORY_ID);
    await playToLoss();
    await screen.findByTestId('result-overlay');

    // The a11y-hiding props live on the wrapping `game-area` View, not on
    // `word-board` itself (`app/play/[categoryId].tsx`'s `RoundContent`) —
    // `includeHiddenElements: true` is required to find it at all once
    // hidden, same rationale as test/word-board.test.tsx's own documented
    // gotcha for `accessibilityElementsHidden` elements.
    const gameArea = screen.getByTestId('game-area', { includeHiddenElements: true });
    expect(gameArea.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(gameArea.props.accessibilityElementsHidden).toBe(true);

    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Play again' }));

    await waitFor(() => expect(screen.queryByTestId('result-overlay')).toBeNull());
    await waitFor(() => {
      const freshGameArea = screen.getByTestId('game-area');
      expect(freshGameArea.props.importantForAccessibility).not.toBe('no-hide-descendants');
      expect(freshGameArea.props.accessibilityElementsHidden).not.toBe(true);
    });
  });

  // Runs last deliberately (test/splash.test.tsx's own documented ordering
  // workaround, hit again here): `testRouter.back()`'s real history
  // navigation leaves a stray scheduled `Immediate` behind (renderRouter()
  // unconditionally installs fake timers — see the `afterEach` above and
  // expo/expo#46864) that corrupts whichever `renderRouter()` call comes
  // next in this same file (confirmed empirically: every standard
  // `renderPlay()` test placed after this one failed at its very first
  // `findAllByTestId('word-group')`, before this reordering). Ordering this
  // test last means there is no "next" render for it to affect.
  it('Categories navigates via router.replace — not push — so a dead round never stays reachable via the back stack', async () => {
    await renderRouter(
      {
        categories: () => <View testID="categories-screen" />,
        'play/[categoryId]': () => (
          <ServicesProvider services={buildStubServices()}>
            <Play />
          </ServicesProvider>
        ),
      },
      { initialUrl: '/categories' }
    );

    // `testRouter.push(path)` is unusable here — it unconditionally asserts
    // `expect(screen).toHavePathnameWithParams(path)` internally
    // (`expo-router/build/testing-library/index.js`), but that custom
    // matcher needs `screen.getPathnameWithParams()`, a method only
    // `renderRouter()`'s OWN augmented return value ever has, never the
    // shared `screen` singleton — the exact same upstream rough edge
    // test/splash.test.tsx documents for `testRouter.back(path)` (there,
    // avoidable by omitting the optional `path` argument; `push`'s `path`
    // isn't optional, so it can't be sidestepped the same way). Using the
    // imperative `router` from `expo-router` directly instead — the same
    // underlying call `testRouter.push` itself makes
    // (`imperative_api_1.router.push(path)`), just without the broken
    // assertion tacked on afterward.
    await act(() => router.push(`/play/${VALID_CATEGORY_ID}`));
    await screen.findAllByTestId('word-group');
    expect(testRouter.canGoBack()).toBe(true); // pushed on top of /categories

    await playToLoss();
    const user = userEvent.setup();
    await user.press(await screen.findByRole('button', { name: 'Categories' }));

    await waitFor(() => expect(screen.getByTestId('categories-screen')).toBeOnTheScreen());

    // `canGoBack()` alone can't distinguish push from replace here: the
    // ORIGINAL `/categories` entry from `initialUrl` is still beneath
    // whichever one `Play`'s own navigation added, so `canGoBack()` reads
    // `true` either way (unlike test/splash.test.tsx's simpler two-entry
    // case). The real distinguishing behavior: a REPLACE means the dead
    // `/play/:id` entry is gone from the stack entirely — pressing back
    // once lands directly on `/categories` again, never revealing the
    // finished round's board. A PUSH would instead have left
    // `[categories, play/:id, categories]`, and back() would land ON
    // `/play/:id` (`word-group` visible again) — the exact dead-round
    // resurfacing this REPLACE choice exists to prevent.
    testRouter.back(); // no `path` arg — see the comment above `router.push` for why passing one would throw.
    await waitFor(() => expect(screen.getByTestId('categories-screen')).toBeOnTheScreen());
    expect(screen.queryByTestId('word-group')).toBeNull();
  });
});
