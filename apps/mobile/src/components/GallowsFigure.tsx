import { useEffect } from 'react';
import Animated, { runOnJS, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import gallows from '@wordfall/design-tokens/gallows.json';
import { tokens } from '@wordfall/design-tokens';
import { useMotion } from '../lib/motion';
import { usePendingAnimations } from '../lib/animation-pending';

export interface GallowsFigureProps {
  wrongCount: number;
  /** Low-memory device fallback (`src/lib/deviceTier.ts`) — renders every visible stroke statically, same as a fully-drawn stroke, with no `useAnimatedProps` draw-on at all. */
  simplified?: boolean;
}

const TOTAL_STROKES = gallows.strokes.length;
const STROKE_COLOR = tokens.color.ink;
const AnimatedPath = Animated.createAnimatedComponent(Path);

interface DrawOnStrokeProps {
  testID: string;
  d: string;
  length: number;
  strokeMs: number;
}

/**
 * The newest stroke's draw-on: `strokeDasharray` seeded from the asset
 * pipeline's measured `length` (§ G0/G3b — mirrors apps/web's
 * `GallowsFigure` CSS approach 1:1, ported to `react-native-svg` +
 * Reanimated's `useAnimatedProps`), `strokeDashoffset` animated
 * `length -> 0` over `useMotion().stroke`.
 *
 * A dedicated sub-component (not inlined in the `.map()` below) because
 * Hooks can only be called for a component that's the SAME one across
 * renders — `GallowsFigure` renders zero-or-one of these at a time (only
 * ever the current newest stroke), and each new wrong guess mounts a FRESH
 * instance (different `key={stroke.id}` position in the strokes array),
 * which is exactly the "restart the draw-on for the new newest stroke"
 * behavior wanted; the stroke that was previously newest re-renders as a
 * plain static `<Path>` below instead (unmounting this component for that
 * stroke, if it was ever mounted).
 *
 * Pending-animation registration (H3b ground truth — H4 gates on this):
 * registers with `usePendingAnimations()` for the SAME reason
 * `AnimationPendingProvider`'s own doc comment lists gallows as one of the
 * only two finite round-relevant animations. Zero-duration (`strokeMs ===
 * 0`, i.e. reduce-motion is on): the chosen design is "don't register at
 * all" — `offset` is seeded straight at its resting value 0 and `begin()`
 * is never called, so there's no `end()` to ever fire and nothing that
 * could deadlock H4's overlay. Unmounting mid-animation calls the same
 * `end()` from the effect's cleanup (idempotent — a safe no-op if the
 * `withTiming` completion callback already fired first).
 */
function DrawOnStroke({ testID, d, length, strokeMs }: DrawOnStrokeProps): React.JSX.Element {
  const { begin } = usePendingAnimations();
  const offset = useSharedValue(strokeMs === 0 ? 0 : length);

  useEffect(() => {
    if (strokeMs === 0) {
      return;
    }
    const end = begin();
    offset.value = withTiming(0, { duration: strokeMs }, (finished) => {
      'worklet';
      if (finished) {
        runOnJS(end)();
      }
    });
    return () => end();
    // Mount-only: this component instance exists for exactly one stroke's
    // one-shot draw-on, for its whole lifetime — re-running on a dep change
    // would replay (or worse, double-register) the same animation.
  }, []);

  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: offset.value }));

  return (
    <AnimatedPath
      testID={testID}
      d={d}
      stroke={STROKE_COLOR}
      strokeWidth={4}
      fill="none"
      strokeDasharray={length}
      animatedProps={animatedProps}
    />
  );
}

/**
 * The hangman figure (§ G0 gallows asset pipeline —
 * `@wordfall/design-tokens/gallows.json` ships the frame plus six named,
 * pre-measured strokes in a fixed build order: head, torso, arm-l, arm-r,
 * leg-l, legs-face — mirrors apps/web's `GallowsFigure` semantics exactly,
 * ported from `<svg>`/CSS to `react-native-svg` + Reanimated). The frame
 * (post and beam) is always fully drawn; strokes appear one per wrong guess
 * in that order, so `legs-face` — which bundles the face details onto the
 * last stroke — only appears at the final, 6th wrong guess.
 *
 * Only the most recently added stroke plays the draw-on animation; every
 * earlier stroke (and, when `simplified` is true, EVERY visible stroke
 * including what would otherwise be the newest) renders fully drawn and
 * static (`strokeDashoffset={0}`, no `useAnimatedProps`), so a re-render
 * for an unrelated reason (e.g. a letter reveal) never replays an old
 * stroke, and low-memory devices never pay for SVG prop animation at all.
 */
export function GallowsFigure({ wrongCount, simplified = false }: GallowsFigureProps): React.JSX.Element {
  const motion = useMotion();
  const visibleCount = Math.max(0, Math.min(wrongCount, TOTAL_STROKES));
  const newestIndex = visibleCount - 1;

  return (
    <Svg
      testID="gallows-figure"
      viewBox={gallows.viewBox}
      accessible
      role="img"
      accessibilityLabel={`${visibleCount} of ${TOTAL_STROKES} wrong guesses`}
    >
      {gallows.frame.map((segment, index) => (
        <Path key={`frame-${index}`} testID={`gallows-frame-${index}`} d={segment.d} stroke={STROKE_COLOR} strokeWidth={4} fill="none" />
      ))}
      {gallows.strokes.slice(0, visibleCount).map((stroke, index) => {
        const isNewest = !simplified && index === newestIndex;
        const testID = `gallows-stroke-${stroke.id}`;

        if (isNewest) {
          return <DrawOnStroke key={stroke.id} testID={testID} d={stroke.d} length={stroke.length} strokeMs={motion.stroke} />;
        }

        return (
          <Path
            key={stroke.id}
            testID={testID}
            d={stroke.d}
            stroke={STROKE_COLOR}
            strokeWidth={4}
            fill="none"
            strokeDasharray={stroke.length}
            strokeDashoffset={0}
          />
        );
      })}
    </Svg>
  );
}
