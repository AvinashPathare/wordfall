import { Pressable, StyleSheet, Text } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { tokens } from '@wordfall/design-tokens';
import { useMotion } from '../lib/motion';

export type KeyCapState = 'default' | 'correct' | 'wrong';

export interface KeyCapProps {
  letter: string;
  state: KeyCapState;
  onPress: (letter: string) => void;
}

const STATE_LABEL: Record<KeyCapState, string> = {
  default: 'not yet guessed',
  correct: 'correct',
  wrong: 'wrong',
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * A single on-screen keyboard key (§4 a11y: "Letter A — not yet guessed /
 * correct / wrong" — mirrors apps/web's KeyCap exactly). Once a letter has
 * been guessed (correct or wrong) the key disables itself — re-guessing it
 * would be a no-op in game-core anyway (`guessLetter`'s `duplicate`
 * outcome), so disabling here keeps that a UI-level no-op too, not just a
 * silent state no-op; `Pressable`'s own `disabled` prop both blocks the
 * press AND sets `accessibilityState.disabled` for free. Wrong keys are
 * dimmed (`opacity`) *and* struck through (`textDecorationLine:
 * 'line-through'` on the label `Text`) — never color-only (H global
 * constraints §4 a11y).
 *
 * Keypress visual feedback (H3b — real animated press-scale, token
 * `keypress`/`keypressScale` via `src/lib/motion.ts`, replacing H3a's plain
 * native `pressed`-state opacity swap): `Pressable`'s own callback-style
 * prop (`style={({pressed}) => [...]}`) can't be mixed with Reanimated's
 * array-based `style` merging (`Animated.createAnimatedComponent` expects a
 * plain style array/object it can append an animated entry onto, not a
 * function it would need to invoke itself) — so pressed-state is no longer
 * read off `Pressable`'s render-prop at all; the scale animation IS the
 * pressed feedback now. `scale` never registers with
 * `usePendingAnimations()` (H3b ground truth: pulse and keypress are the
 * two animations that NEVER register — this one repeats on every tap,
 * registering it would spam begin/end for no "is the round settled?"
 * value).
 */
export function KeyCap({ letter, state, onPress }: KeyCapProps): React.JSX.Element {
  const disabled = state !== 'default';
  const motion = useMotion();
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={`Letter ${letter} — ${STATE_LABEL[state]}`}
      disabled={disabled}
      onPress={() => onPress(letter)}
      onPressIn={() => {
        scale.value = withTiming(motion.scale, { duration: motion.keypress });
      }}
      onPressOut={() => {
        scale.value = withTiming(1, { duration: motion.keypress });
      }}
      style={[styles.key, state === 'correct' ? styles.correct : null, state === 'wrong' ? styles.wrong : null, animatedStyle]}
    >
      <Text
        style={[
          styles.label,
          state === 'correct' ? styles.correctLabel : null,
          state === 'wrong' ? styles.strike : null,
        ]}
      >
        {letter}
      </Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  key: {
    // >=44pt minimum touch target (H global constraints §4 a11y).
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: tokens.color.panel,
  },
  correct: {
    backgroundColor: tokens.color.correct,
  },
  wrong: {
    opacity: 0.5,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: tokens.color.ink,
  },
  correctLabel: {
    color: tokens.color.night,
  },
  strike: {
    textDecorationLine: 'line-through',
  },
});
