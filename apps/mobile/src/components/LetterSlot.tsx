import { useEffect } from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import type { Cell } from '@wordfall/game-core';
import { tokens } from '@wordfall/design-tokens';
import { useMotion } from '../lib/motion';
import { usePendingAnimations } from '../lib/animation-pending';

export interface LetterSlotProps {
  cell: Cell;
  /**
   * Reveal-cascade stagger (§ G3b/H3b — port of web's `WordBoard` ref-diff
   * approach): when a single guess reveals multiple slots at once,
   * `WordBoard` assigns each *newly* revealed slot a `orderIndex * 40ms`
   * delay (board reading order) so the pop animation cascades instead of
   * popping in all at once. `undefined` for slots that aren't part of the
   * latest reveal (including already-revealed slots from an earlier guess,
   * and unrevealed/punct slots) — that `undefined` is also the signal
   * `RevealedLetter` below uses to skip animating altogether.
   */
  revealDelayMs?: number | undefined;
}

const AnimatedText = Animated.createAnimatedComponent(Text);

/**
 * A revealed letter cell that just became revealed THIS render
 * (`revealDelayMs !== undefined`) plays a one-shot pop-in
 * (`withDelay(revealDelayMs, withTiming(1, {duration: motion.reveal}))`,
 * transform/opacity only per the H global motion constraint); one that was
 * already revealed on an earlier render (`revealDelayMs === undefined`)
 * renders at its resting value with no animation at all. Both cases render
 * the SAME final visual (fully visible) — the only difference is whether a
 * fresh entrance plays — which is exactly what makes "already-revealed
 * slots never re-animate on re-render" true for free: `WordBoard` only
 * ever passes a defined `revealDelayMs` to a `LetterSlot` at the render
 * where it *first* flips to revealed (the ref-diff below never marks the
 * same cell "new" twice), so `RevealedLetter` only ever MOUNTS (running its
 * mount-only effect) at that one moment — subsequent re-renders reuse the
 * same component instance (same `key={cellIndex}` in `WordBoard`), whose
 * effect never re-runs.
 *
 * Pending-animation registration (H3b ground truth): registers with
 * `usePendingAnimations()` for a newly-revealed slot with `motion.reveal >
 * 0`, mirroring `GallowsFigure`'s `DrawOnStroke` exactly, including the
 * zero-duration design ("don't register at all" when reduce-motion is on)
 * and the idempotent unmount-cleanup `end()` call.
 */
function RevealedLetter({ char, revealDelayMs }: { char: string; revealDelayMs?: number | undefined }): React.JSX.Element {
  const { begin } = usePendingAnimations();
  const motion = useMotion();
  const isNew = revealDelayMs !== undefined;
  const progress = useSharedValue(isNew ? 0 : 1);

  useEffect(() => {
    if (!isNew) {
      return;
    }
    if (motion.reveal === 0) {
      progress.value = 1;
      return;
    }
    const end = begin();
    progress.value = withDelay(
      revealDelayMs,
      withTiming(1, { duration: motion.reveal }, (finished) => {
        'worklet';
        if (finished) {
          runOnJS(end)();
        }
      })
    );
    return () => end();
    // Mount-only — see this function's own doc comment for why re-running on
    // a later `revealDelayMs`/`motion.reveal` change would be wrong (this
    // instance only ever exists for one "just revealed" moment).
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: 0.8 + progress.value * 0.2 }],
  }));

  return (
    <AnimatedText testID="letter-slot-revealed" style={[styles.slot, styles.revealed, animatedStyle]}>
      {char}
    </AnimatedText>
  );
}

/**
 * A single board cell (§ WordBoard, mirrors apps/web's LetterSlot). Punct
 * cells (`-`/`'`) are pre-filled and unguessable, so they're always visible
 * but taken out of the a11y tree entirely — `accessibilityElementsHidden`
 * (iOS) + `importantForAccessibility="no-hide-descendants"` (Android) is
 * RN's two-platform equivalent of web's single `aria-hidden`. Unrevealed
 * letter cells render a visual mask ("_") but expose their own accessible
 * label — the mask glyph itself is never meaningful to a screen reader.
 */
export function LetterSlot({ cell, revealDelayMs }: LetterSlotProps): React.JSX.Element {
  if (cell.kind === 'punct') {
    return (
      <Text style={styles.slot} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {cell.char}
      </Text>
    );
  }

  if (cell.revealed) {
    return <RevealedLetter char={cell.char} revealDelayMs={revealDelayMs} />;
  }

  return (
    <Text style={[styles.slot, styles.hidden]} accessibilityLabel="hidden letter">
      _
    </Text>
  );
}

const styles = StyleSheet.create({
  slot: {
    minWidth: 18,
    textAlign: 'center',
    fontSize: 22,
    fontWeight: '700',
    color: tokens.color.ink,
  },
  revealed: {},
  hidden: {
    opacity: 0.5,
  },
});
