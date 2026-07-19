import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { tokens } from '@wordfall/design-tokens';
import { useMotion } from '../lib/motion';

export interface ConfettiBurstProps {
  /**
   * Category hue for the burst (§ global constraints — "category hue is
   * payload data, passed as props/context — never hardcoded"). Threaded
   * down from `app/play/[categoryId].tsx`'s own `Category.color` (the same
   * value already used for the accent stripe). Falls back to the gold
   * design token when absent/empty, mirroring apps/web's
   * `confetti-impl.tsx` `resolveColors` — never a raw hex literal either
   * way.
   */
  categoryColor?: string | undefined;
}

const PARTICLE_COUNT = 24;

/**
 * Win-celebration burst duration. `tokens.motion` (packages/design-tokens)
 * has no dedicated confetti/overlay-celebration field — only
 * reveal/keypress/stroke/overlayDelay/transitionMax, none of which describe
 * "how long the win flourish plays" (H4 ground truth: "check for a
 * confetti/overlay token; else pin 1200ms constant with comment") — so this
 * is a local pinned constant, matching apps/web's own `BURST_DURATION_MS`
 * (`apps/web/src/components/confetti-impl.tsx`) for visual parity across
 * platforms.
 */
const BURST_DURATION_MS = 1200;

/**
 * Per-particle color, cycling through a 3-entry palette (index-derived, not
 * random) — `categoryColor` (or its gold fallback) for every third
 * particle, alternating with the gold and correct-green tokens so the burst
 * reads as multicolor rather than a single flat hue, same palette shape as
 * apps/web's `resolveColors`.
 */
function paletteColor(index: number, categoryColor?: string): string {
  const primary = categoryColor && categoryColor.trim() !== '' ? categoryColor.trim() : tokens.color.gold;
  const palette = [primary, tokens.color.gold, tokens.color.correct];
  return palette[index % palette.length]!;
}

/**
 * One particle's outward trajectory — deterministic, index-derived (module
 * rule: no nondeterministic RNG call anywhere in this file — a re-render, a
 * second mount, or a second player's device must always produce the exact
 * same burst shape). `angle` spreads all 24 particles evenly around a full
 * circle; `distance` varies by `index % 5` purely so particles don't all
 * land on one perfect ring — still fully deterministic, just a second
 * index-derived term. `spin` alternates rotation direction by parity so the
 * burst doesn't look like it's all turning the same way.
 */
function trajectory(index: number): { dx: number; dy: number; spin: number } {
  const angle = (2 * Math.PI * index) / PARTICLE_COUNT;
  const distance = 70 + (index % 5) * 14;
  return {
    dx: Math.cos(angle) * distance,
    dy: Math.sin(angle) * distance,
    spin: index % 2 === 0 ? 1 : -1,
  };
}

/**
 * A single confetti particle. Transform/opacity only (H global motion
 * constraint) — `translateX`/`translateY`/`rotate` (all transform
 * primitives) drive the outward+falling spread, `opacity` fades it out;
 * never a layout property (`width`/`height`/`position` are static, set once
 * via `styles.particle`, never touched by the animated style).
 *
 * Deliberately never calls `usePendingAnimations()` — see
 * `ResultOverlay.tsx`'s own file comment for why NOTHING in this component
 * (or that one) ever registers with that counter: confetti only ever plays
 * once the overlay has already passed its own animation-settle gate, so
 * registering here would immediately re-trip that gate and deadlock.
 */
function Particle({ index, categoryColor }: { index: number; categoryColor: string | undefined }): React.JSX.Element {
  const motion = useMotion();
  const progress = useSharedValue(0);
  const { dx, dy, spin } = trajectory(index);

  useEffect(() => {
    if (motion.transition === 0) {
      // Zero-duration path (reduce-motion): seeded straight at the burst's
      // spent/resting value (fully faded, fully displaced) — same "land on
      // the resting frame, no withTiming call at all" convention as H3b's
      // GallowsFigure/LetterSlot zero-duration path
      // (src/lib/animation-pending.tsx's own file comment). `motion.ts` has
      // no dedicated field for "is reduce-motion active" — every field
      // zeroes together (see motion.ts's `ZERO_MOTION`), so any one of them
      // works as the signal; `transition` is reused here for the same
      // reason `WordBoard`'s own pulse gate (`motion.transition > 0`) picks
      // it.
      progress.value = 1;
      return;
    }

    progress.value = withTiming(1, { duration: BURST_DURATION_MS });

    return () => {
      cancelAnimation(progress);
    };
    // Mount-only — this particle plays exactly one burst for its entire
    // lifetime (a fresh ResultOverlay mount creates fresh Particle
    // instances via React's own key-based reconciliation, never reuses
    // this one for a second round).
  }, []);

  const style = useAnimatedStyle(() => ({
    opacity: 1 - progress.value,
    transform: [
      { translateX: dx * progress.value },
      { translateY: dy * progress.value + 60 * progress.value * progress.value },
      { rotate: `${spin * progress.value * 320}deg` },
    ],
  }));

  return (
    <Animated.View
      testID="confetti-particle"
      style={[styles.particle, { backgroundColor: paletteColor(index, categoryColor) }, style]}
    />
  );
}

/**
 * Hand-rolled win-celebration burst (H4 ground truth: "confetti is
 * hand-rolled Reanimated" — no new dependency added, unlike apps/web's
 * `canvas-confetti`). `PARTICLE_COUNT` (24) plain particle views, each
 * animating transform/opacity only, fired once on mount and self-cancelling
 * on unmount (`cancelAnimation` in each particle's own effect cleanup — no
 * state updates after unmount, no dangling timers: unlike apps/web's
 * `setInterval`-driven repeated bursts, every particle here is a single
 * `withTiming` run with its own cleanup, nothing left running loose to
 * "reset").
 */
export function ConfettiBurst({ categoryColor }: ConfettiBurstProps): React.JSX.Element {
  return (
    <View testID="confetti-burst" pointerEvents="none" style={styles.container}>
      {Array.from({ length: PARTICLE_COUNT }, (_, index) => (
        <Particle key={index} index={index} categoryColor={categoryColor} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  particle: {
    position: 'absolute',
    width: 6,
    height: 10,
    borderRadius: 2,
  },
});
