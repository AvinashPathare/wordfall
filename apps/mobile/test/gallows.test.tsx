import { afterEach, describe, expect, it } from '@jest/globals';
import { Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { setUpTests } from 'react-native-reanimated';
import gallows from '@wordfall/design-tokens/gallows.json';
import { GallowsFigure } from '../src/components/GallowsFigure';
import { AnimationPendingProvider, usePendingAnimations } from '../src/lib/animation-pending';
import { setReduceMotionOverride } from '../src/lib/motion';

/**
 * `GallowsFigure` is the one component in this task that needs REAL
 * (unmocked) `react-native-reanimated`, not `react-native-reanimated/mock`:
 * the mock's `Animated.createAnimatedComponent` is a plain identity
 * function (`ID`), so `AnimatedPath = Animated.createAnimatedComponent(Path)`
 * would literally BE `Path` itself under the mock — no wrapping happens —
 * and `useAnimatedProps`'s mocked return value (a plain object) then gets
 * passed to `react-native-svg`'s `Path` as a prop literally named
 * `animatedProps`, which `Path` doesn't understand and drops entirely
 * (confirmed empirically via a throwaway spike: the rendered element's
 * `.props` had no `strokeDashoffset` key at all under the mock). Real
 * reanimated's `createAnimatedComponent` genuinely merges `animatedProps`'s
 * computed values onto the wrapped host element's OWN props — confirmed
 * empirically the opposite way: the SAME spike, unmocked, showed
 * `strokeDashoffset` present and equal to the shared value's INITIAL value
 * (87.96, the starting `length` — not 0, since no animation frame had
 * elapsed yet in the synchronous test). That initial-value read is exactly
 * what's asserted below: proof the animated prop is really wired up
 * (`length -> 0` registered, not yet progressed), without asserting on real
 * animation *timing* (jsdom-class limitation — see this task's brief).
 *
 * `setUpTests()` (from `react-native-reanimated` itself — its own
 * documented Jest testing utility, re-exported at the package root) wires
 * up `toHaveAnimatedProps`/`toHaveAnimatedStyle` custom matchers; not used
 * directly below (plain `.props.strokeDashoffset` reads sufficed and are
 * more transparent about the react-native-svg quirk documented next to
 * them), called here anyway since it's the documented setup step and costs
 * nothing.
 *
 * No `jest.mock('react-native-reanimated', ...)` in this file — real
 * reanimated works out of the box here because jest.config.js's
 * `moduleNameMapper` already redirects `react-native-worklets` (reanimated's
 * own transitive dependency) to its bundled Jest mock; see that file's
 * comment for the full story of why that specific fix was needed and what
 * else was tried first.
 */
setUpTests();

const TOTAL_STROKES = gallows.strokes.length; // 6, per the asset pipeline's fixed build order.

function CountProbe(): React.JSX.Element {
  const { count } = usePendingAnimations();
  return <Text testID="pending-count">{count}</Text>;
}

async function renderGallows(wrongCount: number, options?: { simplified?: boolean }) {
  // `exactOptionalPropertyTypes` (packages/config's shared tsconfig) treats
  // an explicit `simplified: undefined` as distinct from omitting the prop
  // entirely — spreading conditionally (rather than passing
  // `options?.simplified` straight through) keeps `GallowsFigureProps`'s
  // `simplified?: boolean` satisfied in both directions.
  const simplifiedProp = options?.simplified !== undefined ? { simplified: options.simplified } : {};
  return render(
    <AnimationPendingProvider>
      <GallowsFigure wrongCount={wrongCount} {...simplifiedProp} />
      <CountProbe />
    </AnimationPendingProvider>
  );
}

function pendingCount(): number {
  return Number(screen.getByTestId('pending-count').children[0]);
}

describe('GallowsFigure', () => {
  afterEach(async () => {
    // see src/lib/motion.ts's file comment — module-level, must reset per
    // test. Wrapped in (and awaited — RNTL's act() must be, same gotcha as
    // fireEvent()/act() elsewhere in this suite) act(): the reset
    // synchronously notifies every currently-mounted useMotion() listener
    // (including the PREVIOUS test's still-mounted tree, since RNTL's own
    // auto-cleanup between tests hasn't necessarily run yet at afterEach
    // time), which would otherwise log a spurious "not wrapped in act()"
    // warning.
    await act(() => {
      setReduceMotionOverride(false);
    });
  });

  it('always renders every frame segment, regardless of wrongCount', async () => {
    await renderGallows(0);

    for (let index = 0; index < gallows.frame.length; index += 1) {
      expect(screen.getByTestId(`gallows-frame-${index}`)).toBeOnTheScreen();
    }
  });

  it('renders exactly wrongCount strokes, in the fixed build order', async () => {
    await renderGallows(3);

    for (const stroke of gallows.strokes.slice(0, 3)) {
      expect(screen.getByTestId(`gallows-stroke-${stroke.id}`)).toBeOnTheScreen();
    }
    for (const stroke of gallows.strokes.slice(3)) {
      expect(screen.queryByTestId(`gallows-stroke-${stroke.id}`)).toBeNull();
    }
  });

  it('clamps at 6 strokes even if wrongCount exceeds the total (defensive — game-core itself never allows this)', async () => {
    await renderGallows(9);

    expect(screen.getAllByTestId(/^gallows-stroke-/)).toHaveLength(TOTAL_STROKES);
  });

  it('accessibility label reads "N of 6 wrong guesses"', async () => {
    await renderGallows(3);

    expect(screen.getByRole('img', { name: '3 of 6 wrong guesses' })).toBeOnTheScreen();
  });

  it('the newest stroke is animated: strokeDashoffset starts at its own measured length (registered draw-on, not yet progressed)', async () => {
    await renderGallows(3);

    const newest = gallows.strokes[2]!;
    const el = screen.getByTestId(`gallows-stroke-${newest.id}`);
    expect(el.props.strokeDashoffset).toBe(newest.length);
  });

  it('earlier strokes are static: strokeDashoffset is NOT their length (drawn, not animating)', async () => {
    await renderGallows(3);

    // react-native-svg quirk (confirmed empirically): a literal
    // `strokeDashoffset={0}` prop is normalized to `null` by the time it
    // reaches the rendered host element (falsy-zero handling somewhere in
    // its own prop extraction) — a NON-zero static value passes through as
    // the real number unchanged. Either way, the one invariant this test
    // actually needs holds: a static stroke's offset is never its own
    // `length` (which is what "still animating/undrawn" would look like).
    for (const stroke of gallows.strokes.slice(0, 2)) {
      const el = screen.getByTestId(`gallows-stroke-${stroke.id}`);
      expect(el.props.strokeDashoffset).not.toBe(stroke.length);
    }
  });

  it('simplified: every visible stroke renders statically, including what would otherwise be the newest', async () => {
    await renderGallows(3, { simplified: true });

    for (const stroke of gallows.strokes.slice(0, 3)) {
      const el = screen.getByTestId(`gallows-stroke-${stroke.id}`);
      expect(el.props.strokeDashoffset).not.toBe(stroke.length);
    }
  });

  describe('pending-animation counter (H4 gates on this)', () => {
    it('mounting with full motion registers exactly one pending animation for the newest stroke', async () => {
      await renderGallows(3);

      expect(pendingCount()).toBe(1);
    });

    it('zero-duration path (reduce-motion on): never registers — begin() is never called, so count stays 0', async () => {
      setReduceMotionOverride(true);

      await renderGallows(3);

      expect(pendingCount()).toBe(0);
    });

    it('unmounting mid-animation ends its registration (cleanup) — count returns to 0', async () => {
      // The provider (and the count probe reading it) stay mounted
      // throughout; only `GallowsFigure` itself is removed via `rerender`,
      // so `pendingCount()` can be read both before AND after — proving the
      // registration this specific stroke made is actually released on
      // unmount, not just "count happens to be 0 because everything's gone".
      const utils = await render(
        <AnimationPendingProvider>
          <GallowsFigure wrongCount={3} />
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
