import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { useEffect } from 'react';
import { Text } from 'react-native';
import { act, render, screen, fireEvent } from '@testing-library/react-native';
import type { Cell } from '@wordfall/game-core';

/**
 * `react-native-reanimated/mock` (the package's own official Jest mock,
 * per its README/docs — distinct from `test/gallows.test.tsx`'s choice of
 * REAL reanimated, see that file's comment for why the two differ) is used
 * for every test in THIS file. `Animated.createAnimatedComponent` under the
 * mock is a plain identity function, so the mocked `useSharedValue` also
 * does NOT persist state across re-renders (confirmed empirically via a
 * throwaway spike: a `scale.value` mutated in an event handler was back to
 * its initial value by the very next render, since the mock's
 * `useSharedValue` has no `useRef`-style persistence under the hood) —
 * meaning reading a FINAL computed style/prop after an interaction is not a
 * reliable signal here. What IS reliable, and what every test below uses
 * instead: wrapping `withTiming`/`withDelay`/`withRepeat` in `jest.fn()`
 * around the mock's own (synchronous, immediate-resolution) implementations
 * — the spy still records real call arguments regardless of the mock's own
 * behavior, which is exactly "assert props/structure, not real animation
 * timing" (this task's brief) applied to call-site wiring instead of
 * rendered output.
 */
jest.mock('react-native-reanimated', () => {
  // `react-native-reanimated/mock` ships no `.d.ts` of its own (only its
  // root `react-native-reanimated` entry point is typed) — cast to the root
  // module's type instead of leaving this untyped; the mock re-exports the
  // same named surface (`withTiming`, `withDelay`, `withRepeat`,
  // `Animated`, ...), just with mocked implementations.
  const actual = jest.requireActual('react-native-reanimated/mock') as typeof import('react-native-reanimated');
  return {
    ...actual,
    withTiming: jest.fn(actual.withTiming),
    withDelay: jest.fn(actual.withDelay),
    withRepeat: jest.fn(actual.withRepeat),
  };
});

import { withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import { WordBoard } from '../src/components/WordBoard';
import { KeyCap } from '../src/components/KeyCap';
import { AnimationPendingProvider, usePendingAnimations } from '../src/lib/animation-pending';
import { setReduceMotionOverride } from '../src/lib/motion';

const mockedWithTiming = withTiming as jest.Mock;
const mockedWithDelay = withDelay as jest.Mock;
const mockedWithRepeat = withRepeat as jest.Mock;

function letterCell(char: string, revealed: boolean): Cell {
  return { char, kind: 'letter', revealed };
}

function CountProbe(): React.JSX.Element {
  const { count } = usePendingAnimations();
  return <Text testID="pending-count">{count}</Text>;
}

function pendingCount(): number {
  return Number(screen.getByTestId('pending-count').children[0]);
}

describe('Reveal cascade (WordBoard ref-diff -> LetterSlot)', () => {
  afterEach(async () => {
    jest.clearAllMocks();
    // Wrapped in (and awaited) act() — see test/gallows.test.tsx's
    // identical afterEach comment for why (the module-level reset
    // synchronously notifies any still-mounted useMotion() listener from
    // the just-finished test; an un-awaited act() corrupts later tests'
    // act() tracking, same gotcha as fireEvent() elsewhere in this file).
    await act(() => {
      setReduceMotionOverride(false);
    });
  });

  it('newly-revealed slots get index*40ms delay wiring, in board reading order', async () => {
    const hidden: Cell[][] = [[letterCell('C', false), letterCell('A', false), letterCell('T', false)]];
    const revealed: Cell[][] = [[letterCell('C', true), letterCell('A', true), letterCell('T', false)]];

    const utils = await render(<WordBoard words={hidden} />);
    mockedWithDelay.mockClear(); // first-mount is never a "reveal" in real play (a fresh round starts fully hidden) — isolate the rerender's cascade only.

    await utils.rerender(<WordBoard words={revealed} />);

    expect(mockedWithDelay).toHaveBeenCalledTimes(2);
    expect(mockedWithDelay.mock.calls[0]![0]).toBe(0); // C, board-reading-order index 0
    expect(mockedWithDelay.mock.calls[1]![0]).toBe(40); // A, index 1
  });

  it('slots that were already revealed never re-animate on a later re-render', async () => {
    const hidden: Cell[][] = [[letterCell('C', false), letterCell('A', false)]];
    const oneRevealed: Cell[][] = [[letterCell('C', true), letterCell('A', false)]];

    const utils = await render(<WordBoard words={hidden} />);
    await utils.rerender(<WordBoard words={oneRevealed} />);
    expect(mockedWithDelay).toHaveBeenCalledTimes(1); // C only

    mockedWithDelay.mockClear();
    mockedWithTiming.mockClear();

    // Re-render with the EXACT SAME words (e.g. an unrelated parent
    // re-render, like a sibling gallows-stroke update) — C is still
    // revealed, A still isn't; nothing newly revealed this time.
    await utils.rerender(<WordBoard words={oneRevealed} />);

    expect(mockedWithDelay).not.toHaveBeenCalled();
  });

  it('a single guess revealing multiple occurrences at once cascades all of them together', async () => {
    // "AHA" — guessing A reveals both A's in the same guess/render.
    const hidden: Cell[][] = [[letterCell('A', false), letterCell('H', false), letterCell('A', false)]];
    const revealed: Cell[][] = [[letterCell('A', true), letterCell('H', false), letterCell('A', true)]];

    const utils = await render(<WordBoard words={hidden} />);
    mockedWithDelay.mockClear();

    await utils.rerender(<WordBoard words={revealed} />);

    expect(mockedWithDelay).toHaveBeenCalledTimes(2);
    expect(mockedWithDelay.mock.calls.map((call) => call[0])).toEqual([0, 40]);
  });

  describe('zero-duration path (reduce-motion on)', () => {
    it('never registers a pending animation for a newly-revealed slot', async () => {
      setReduceMotionOverride(true);
      const hidden: Cell[][] = [[letterCell('C', false)]];
      const revealed: Cell[][] = [[letterCell('C', true)]];

      const utils = await render(
        <AnimationPendingProvider>
          <WordBoard words={hidden} />
          <CountProbe />
        </AnimationPendingProvider>
      );
      expect(pendingCount()).toBe(0);

      await utils.rerender(
        <AnimationPendingProvider>
          <WordBoard words={revealed} />
          <CountProbe />
        </AnimationPendingProvider>
      );

      expect(pendingCount()).toBe(0);
    });
  });

  describe('pending-animation counter registers real (non-zero-duration) reveals', () => {
    it('a newly-revealed slot registers exactly one pending animation', async () => {
      const hidden: Cell[][] = [[letterCell('C', false)]];
      const revealed: Cell[][] = [[letterCell('C', true)]];

      const utils = await render(
        <AnimationPendingProvider>
          <WordBoard words={hidden} />
          <CountProbe />
        </AnimationPendingProvider>
      );
      expect(pendingCount()).toBe(0);

      // The mock's default `withTiming` invokes its completion callback
      // SYNCHRONOUSLY (`callback?.(true)`, immediately, per
      // `react-native-reanimated/mock`'s own implementation) — unlike real
      // reanimated (see test/gallows.test.tsx), where a `withTiming`
      // callback only fires once an actual animation frame elapses. Left
      // at its default here, `begin()` and its `end()` would fire back to
      // back within the same synchronous render, and this test would only
      // ever observe the NET result (0), never the transient registration.
      // Overriding just this one call to skip invoking the callback keeps
      // the registration open long enough to observe — the ACTUAL
      // completion/end() wiring is exercised structurally instead (this
      // describe block's own "unmount ends registration" test below, and
      // test/gallows.test.tsx's real-timing-free equivalent).
      mockedWithTiming.mockImplementationOnce((toValue: unknown) => toValue);

      await utils.rerender(
        <AnimationPendingProvider>
          <WordBoard words={revealed} />
          <CountProbe />
        </AnimationPendingProvider>
      );

      expect(pendingCount()).toBe(1);
    });

    it('unmounting mid-animation ends its registration (cleanup)', async () => {
      const revealed: Cell[][] = [[letterCell('C', true)]];

      const utils = await render(
        <AnimationPendingProvider>
          <WordBoard words={[[letterCell('C', false)]]} />
          <CountProbe />
        </AnimationPendingProvider>
      );

      mockedWithTiming.mockImplementationOnce((toValue: unknown) => toValue); // see previous test's comment.
      await utils.rerender(
        <AnimationPendingProvider>
          <WordBoard words={revealed} />
          <CountProbe />
        </AnimationPendingProvider>
      );
      expect(pendingCount()).toBe(1);

      await utils.rerender(
        <AnimationPendingProvider>
          <CountProbe />
        </AnimationPendingProvider>
      );

      expect(pendingCount()).toBe(0);
    });
  });
});

describe('Pulse ("one letter left")', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('exactly one distinct unrevealed letter AND pulseEnabled -> withRepeat is wired up (infinite, reversing)', async () => {
    // "CAT" with C and T revealed — only A remains, one distinct letter.
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false), letterCell('T', true)]];

    await render(<WordBoard words={words} pulseEnabled />);

    expect(mockedWithRepeat).toHaveBeenCalledWith(expect.anything(), -1, true);
  });

  it('more than one distinct unrevealed letter -> no pulse, withRepeat never called', async () => {
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false), letterCell('T', false)]];

    await render(<WordBoard words={words} pulseEnabled />);

    expect(mockedWithRepeat).not.toHaveBeenCalled();
  });

  it('pulseEnabled=false (e.g. round no longer playing) suppresses the pulse even with one letter left', async () => {
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false), letterCell('T', true)]];

    await render(<WordBoard words={words} pulseEnabled={false} />);

    expect(mockedWithRepeat).not.toHaveBeenCalled();
  });

  it('never registers in the pending-animation counter, even while actively pulsing', async () => {
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false), letterCell('T', true)]];

    await render(
      <AnimationPendingProvider>
        <WordBoard words={words} pulseEnabled />
        <CountProbe />
      </AnimationPendingProvider>
    );

    expect(mockedWithRepeat).toHaveBeenCalled(); // sanity: pulse really is active
    expect(pendingCount()).toBe(0);
  });
});

describe('KeyCap keypress scale (useMotion() keypress/keypressScale via Reanimated)', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('pressIn animates scale toward useMotion().scale (0.92) over useMotion().keypress (90ms)', async () => {
    await render(<KeyCap letter="A" state="default" onPress={jest.fn()} />);

    // `fireEvent()` must itself be awaited (RNTL v14 — see
    // test/settings.test.tsx's own documented gotcha: an un-awaited
    // fireEvent()/act() call corrupts act() tracking for later
    // tests/assertions in the same file, not just this one).
    await fireEvent(screen.getByRole('button', { name: /^Letter A/ }), 'pressIn');

    expect(mockedWithTiming).toHaveBeenCalledWith(0.92, { duration: 90 });
  });

  it('pressOut animates scale back to 1 over the same duration', async () => {
    await render(<KeyCap letter="A" state="default" onPress={jest.fn()} />);
    const key = screen.getByRole('button', { name: /^Letter A/ });

    await fireEvent(key, 'pressIn');
    mockedWithTiming.mockClear();
    await fireEvent(key, 'pressOut');

    expect(mockedWithTiming).toHaveBeenCalledWith(1, { duration: 90 });
  });

  it('never registers in the pending-animation counter', async () => {
    await render(
      <AnimationPendingProvider>
        <KeyCap letter="A" state="default" onPress={jest.fn()} />
        <CountProbe />
      </AnimationPendingProvider>
    );

    await fireEvent(screen.getByRole('button', { name: /^Letter A/ }), 'pressIn');

    expect(pendingCount()).toBe(0);
  });
});

describe('AnimationPendingProvider / usePendingAnimations (H4 interface — provider mechanics)', () => {
  it('begin() increments count; its returned end() decrements it', async () => {
    let api: ReturnType<typeof usePendingAnimations> | undefined;
    function Probe() {
      api = usePendingAnimations();
      return <Text testID="count">{api.count}</Text>;
    }

    await render(
      <AnimationPendingProvider>
        <Probe />
      </AnimationPendingProvider>
    );
    expect(screen.getByTestId('count').children[0]).toBe('0');

    // begin()/end() must be invoked inside act() since they synchronously
    // update the provider's React state. RNTL's act() must itself be
    // awaited (per test/settings.test.tsx's own documented gotcha for
    // un-awaited act()/fireEvent() calls corrupting later assertions/tests).
    let end: (() => void) | undefined;
    await act(() => {
      end = api!.begin();
    });
    expect(screen.getByTestId('count').children[0]).toBe('1');

    await act(() => {
      end!();
    });
    expect(screen.getByTestId('count').children[0]).toBe('0');
  });

  it('double-end is safe: calling the same end() twice never drops count below what a single end() would', async () => {
    let api: ReturnType<typeof usePendingAnimations> | undefined;
    function Probe() {
      api = usePendingAnimations();
      return <Text testID="count">{api.count}</Text>;
    }

    await render(
      <AnimationPendingProvider>
        <Probe />
      </AnimationPendingProvider>
    );

    let end1: (() => void) | undefined;
    let end2: (() => void) | undefined;
    await act(() => {
      end1 = api!.begin();
    });
    await act(() => {
      end2 = api!.begin();
    });
    expect(screen.getByTestId('count').children[0]).toBe('2');

    await act(() => {
      end1!();
      end1!(); // double-call — must not double-decrement
    });
    expect(screen.getByTestId('count').children[0]).toBe('1');

    await act(() => {
      end2!();
    });
    expect(screen.getByTestId('count').children[0]).toBe('0');
  });

  it('each provider mount owns its own isolated count', async () => {
    function Probe({ testID }: { testID: string }) {
      const { count } = usePendingAnimations();
      return <Text testID={testID}>{count}</Text>;
    }

    let apiA: ReturnType<typeof usePendingAnimations> | undefined;
    function ProbeA() {
      apiA = usePendingAnimations();
      return <Text testID="count-a">{apiA.count}</Text>;
    }

    await render(
      <>
        <AnimationPendingProvider>
          <ProbeA />
        </AnimationPendingProvider>
        <AnimationPendingProvider>
          <Probe testID="count-b" />
        </AnimationPendingProvider>
      </>
    );

    await act(() => {
      apiA!.begin();
    });

    expect(screen.getByTestId('count-a').children[0]).toBe('1');
    expect(screen.getByTestId('count-b').children[0]).toBe('0'); // untouched by the other provider's begin()
  });

  it('usePendingAnimations() outside a provider is a safe no-op (count always 0, begin() returns a no-op end)', async () => {
    function Probe() {
      const { begin, count } = usePendingAnimations();
      return (
        <>
          <Text testID="count">{count}</Text>
          <Text testID="end-is-function">{typeof begin() === 'function' ? 'yes' : 'no'}</Text>
        </>
      );
    }

    await render(<Probe />);

    expect(screen.getByTestId('count').children[0]).toBe('0');
    expect(screen.getByTestId('end-is-function').children[0]).toBe('yes');
  });

  describe('getCount() (H4 fix — synchronous read, closes the one-render-early overlay/a11y race)', () => {
    it('getCount() is readable immediately after begin()/end(), inside the same act() callback — before its own count state update has been flushed to a re-render', async () => {
      let api: ReturnType<typeof usePendingAnimations> | undefined;
      function Probe() {
        api = usePendingAnimations();
        return null;
      }

      await render(
        <AnimationPendingProvider>
          <Probe />
        </AnimationPendingProvider>
      );
      expect(api!.getCount()).toBe(0);

      let end: (() => void) | undefined;
      await act(() => {
        end = api!.begin();
        // Read INSIDE the same act() callback, synchronously after begin()
        // returns — no `count` (state) re-render has been committed yet at
        // this point in the callback, but getCount() must already report 1:
        // begin() mutates its backing ref BEFORE it ever calls setCount
        // (src/lib/animation-pending.tsx's own doc comment).
        expect(api!.getCount()).toBe(1);
      });
      expect(api!.getCount()).toBe(1);

      await act(() => {
        end!();
        expect(api!.getCount()).toBe(0);
      });
      expect(api!.getCount()).toBe(0);
    });

    it("getCount() reflects a same-commit sibling's begin() from inside another component's own mount effect — the exact interleaving H4's ResultOverlay/RoundContent effects rely on", async () => {
      const observedOnFirstCommit: number[] = [];

      // Mirrors RevealedLetter's/DrawOnStroke's own mount-effect begin()
      // call — a fresh registration made from a just-mounted sibling's
      // effect, in the SAME commit as the observer below.
      function Registrar() {
        const { begin } = usePendingAnimations();
        useEffect(() => {
          begin();
        }, []);
        return null;
      }

      // Declared AFTER Registrar (same JSX order H4's `game-area` /
      // `ResultOverlay` sibling pair uses) — React runs a commit's effects
      // in render/declaration order, so this effect always fires after
      // Registrar's own effect within the SAME commit.
      function Observer() {
        const { getCount } = usePendingAnimations();
        useEffect(() => {
          // A `count` (state)-backed read here would still see the STALE
          // pre-registration value on this exact commit — state updates
          // from Registrar's begin() only apply on a LATER render.
          // getCount() must not be stale.
          observedOnFirstCommit.push(getCount());
          // Mount-only — this test only cares what the FIRST commit sees.
        }, []);
        return null;
      }

      await render(
        <AnimationPendingProvider>
          <Registrar />
          <Observer />
        </AnimationPendingProvider>
      );

      expect(observedOnFirstCommit).toEqual([1]);
    });
  });
});
