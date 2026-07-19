import { describe, expect, it, jest, afterEach } from '@jest/globals';
import { createElement, useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, render, renderHook, waitFor } from '@testing-library/react-native';
import { tokens } from '@wordfall/design-tokens';
import { setReduceMotionOverride, syncOsReduceMotionForTests, useMotion } from '../src/lib/motion';

/**
 * I-1 fix (final review of Workstream H): `motion.ts` now resolves the OS
 * `AccessibilityInfo.isReduceMotionEnabled()` answer ONCE, into a
 * module-level cache — mirroring how `currentOverride` (H6) already works —
 * instead of every `useMotion()` instance re-running its OWN async check
 * inside a per-instance mount effect and seeding `useState(false)`
 * regardless. `useMotion()` now seeds its state SYNCHRONOUSLY from that
 * cache on every render, including the very first one for a
 * freshly-mounted instance.
 *
 * This matters because `RevealedLetter` (`src/components/LetterSlot.tsx`,
 * `motion.reveal === 0` check) and `Particle`
 * (`src/components/ConfettiBurst.tsx`, `motion.transition === 0` check) read
 * `motion` inside their OWN mount-only effects, on the SAME commit they
 * mount, to decide whether to animate at all — a mount-only effect never
 * re-runs, so if it read a stale "full motion" value once, it plays the
 * animation regardless of what `useMotion()` reports a tick later. Under the
 * OLD per-instance-async design, EVERY freshly-mounted consumer read stale
 * full-motion on its first commit, even with OS reduce-motion on, because
 * the per-instance check hadn't resolved yet at that point — every prior
 * zero-duration test in this codebase only ever drove
 * `setReduceMotionOverride(true)` (synchronous, immune to this gap by
 * construction), never the OS arm at mount time. The tests below close that
 * blind spot directly.
 *
 * **Why `syncOsReduceMotionForTests()` instead of resetting Jest's module
 * registry.** This file's own top-level `import { useMotion } from
 * '../src/lib/motion'` above already triggered motion.ts's real,
 * once-at-load population before any `it()` body runs — using whatever
 * `@react-native/jest-preset`'s default `AccessibilityInfo.isReduceMotionEnabled`
 * mock returned at THAT moment (always `Promise.resolve(false)`, see that
 * mock's own source), too late for any in-test `jest.spyOn` to influence. A
 * `jest.isolateModules()`/`jest.resetModules()` re-require (the pattern
 * test/storage.test.ts and test/composition-root.test.ts use for this exact
 * class of "resolved once at load time" problem) was tried here first and
 * rejected: it also resets `react`/`@testing-library/react-native`, and
 * `@testing-library/react-native`'s own module top level registers GLOBAL
 * `beforeAll`/`afterEach`/`afterAll` hooks — re-requiring it from inside a
 * running test throws "Hooks cannot be defined inside tests" (confirmed
 * empirically). `motion.ts` instead exports `syncOsReduceMotionForTests()` —
 * the exact same population step real module load runs once, re-invokable
 * on demand — so each test can deterministically set the shared
 * module-level OS cache via a freshly-mocked
 * `AccessibilityInfo.isReduceMotionEnabled()`, entirely within this file's
 * one already-cached `react`/`react-native`/`@testing-library/react-native`
 * instances.
 */

const addEventListenerMock = AccessibilityInfo.addEventListener as jest.Mock;

describe('useMotion', () => {
  afterEach(async () => {
    jest.restoreAllMocks();
    // Wrapped in (and awaited) act() — see test/gallows.test.tsx's/
    // test/cascade.test.tsx's identical afterEach comment for why: this
    // reset synchronously notifies any still-mounted useMotion() listener
    // from the just-finished test (e.g. a `renderHook()` result nothing in
    // that test explicitly unmounted), and an un-awaited/un-wrapped act()
    // corrupts later tests' act() tracking. Restored to the preset's own
    // default (`() => Promise.resolve(false)`) by `restoreAllMocks()` above
    // — re-running the sync step now resets the shared module-level OS cache
    // back to `false` for the next test.
    await act(async () => {
      setReduceMotionOverride(false);
      await syncOsReduceMotionForTests();
    });
  });

  describe('OS reduce-motion resolved at module load', () => {
    it('OFF: returns the token durations unchanged, seeded synchronously on the first render', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
      await syncOsReduceMotionForTests();

      const { result } = await renderHook(() => useMotion());

      expect(result.current).toEqual({
        reveal: tokens.motion.reveal,
        keypress: tokens.motion.keypress,
        stroke: tokens.motion.stroke,
        overlayDelay: tokens.motion.overlayDelay,
        transition: tokens.motion.transitionMax,
        scale: tokens.motion.keypressScale,
      });
    });

    it('ON: zeroes every duration, seeded synchronously on the first render (no waitFor needed)', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      await syncOsReduceMotionForTests();

      const { result } = await renderHook(() => useMotion());

      expect(result.current.reveal).toBe(0);
      expect(result.current.keypress).toBe(0);
      expect(result.current.stroke).toBe(0);
      expect(result.current.overlayDelay).toBe(0);
      expect(result.current.transition).toBe(0);
    });

    it('ON: does NOT zero `scale` — it is a visual target value, not a duration (see motion.ts doc comment)', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      await syncOsReduceMotionForTests();

      const { result } = await renderHook(() => useMotion());

      expect(result.current.scale).toBe(tokens.motion.keypressScale);
    });

    /**
     * The literal I-1 regression test: a mount-only effect that mirrors
     * `RevealedLetter`'s (`src/components/LetterSlot.tsx:55-77`) and
     * `Particle`'s (`src/components/ConfettiBurst.tsx:85-110`) own pattern
     * exactly — read `motion` once, in an empty-deps `useEffect`, on the
     * commit it mounts, and never again. No `waitFor` here on purpose: the
     * whole point is that the FIRST (and, for a mount-only effect, ONLY)
     * read already reflects OS reduce-motion, with no "starts full, flips to
     * zero a tick later" window such an effect could read straight through.
     */
    it('a mount-only one-shot-animation reader gets zero-duration on its VERY FIRST commit', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      await syncOsReduceMotionForTests(); // cache already settled BEFORE anything mounts.

      let capturedOnMount: number | null = null;

      function MountOnlyReveal(): null {
        const motion = useMotion();
        useEffect(() => {
          if (capturedOnMount === null) {
            capturedOnMount = motion.reveal;
          }
          // Mount-only — see this test's own doc comment.
        }, []);
        return null;
      }

      await render(createElement(MountOnlyReveal));

      expect(capturedOnMount).toBe(0);
    });
  });

  describe('OS reduce-motion changes live (reduceMotionChanged)', () => {
    it('an already-mounted useMotion() instance updates when the OS fires reduceMotionChanged', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
      await syncOsReduceMotionForTests();

      const { result } = await renderHook(() => useMotion());
      expect(result.current.reveal).toBeGreaterThan(0);

      // `addEventListener('reduceMotionChanged', ...)` is called exactly
      // once, at real module load (this file's own top-level import) — its
      // call history on the persistent preset mock survives for the whole
      // file, so the registered handler can be read directly, with no
      // per-test re-subscription needed.
      const registeredCall = addEventListenerMock.mock.calls.find(([eventName]) => eventName === 'reduceMotionChanged');
      if (!registeredCall) {
        throw new Error('expected motion.ts to subscribe to AccessibilityInfo reduceMotionChanged at module load');
      }
      const handler = registeredCall[1] as (enabled: boolean) => void;

      await act(async () => {
        handler(true);
      });

      await waitFor(() => expect(result.current.reveal).toBe(0));
    });
  });
});
