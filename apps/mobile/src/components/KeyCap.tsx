import { Pressable, StyleSheet, Text } from 'react-native';
import { tokens } from '@wordfall/design-tokens';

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
 * Keypress visual feedback here is a plain `Pressable` `pressed`-state style
 * swap (native, non-animated) — H3a's explicit scope excludes Reanimated;
 * H3b adds the real animated press-scale (token `keypress`/`keypressScale`
 * via `src/lib/motion.ts`).
 */
export function KeyCap({ letter, state, onPress }: KeyCapProps): React.JSX.Element {
  const disabled = state !== 'default';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Letter ${letter} — ${STATE_LABEL[state]}`}
      disabled={disabled}
      onPress={() => onPress(letter)}
      style={({ pressed }) => [
        styles.key,
        state === 'correct' ? styles.correct : null,
        state === 'wrong' ? styles.wrong : null,
        pressed && !disabled ? styles.pressed : null,
      ]}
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
    </Pressable>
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
  pressed: {
    opacity: 0.85,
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
