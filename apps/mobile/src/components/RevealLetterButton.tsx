import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text } from 'react-native';
import type { RoundState } from '@wordfall/game-core';
import { tokens } from '@wordfall/design-tokens';
import { buildResultAnnouncement } from '../lib/announcements';
import { buildHintAnnouncement } from '../lib/hint-announcement';

export interface RevealLetterButtonProps {
  round: RoundState;
  hintUsed: boolean;
  onHint: () => void;
}

/**
 * "Reveal a letter" hint button (H7). Calls `useGameRound`'s own `useHint()`
 * (passed in as `onHint` — `app/play/[categoryId].tsx` wires the hook's real
 * function straight through) and announces which letter it revealed via
 * `AccessibilityInfo.announceForAccessibility`, the same channel
 * `handleGuess` (H3b/H4) uses for per-guess/result announcements — this
 * component owns that one extra, narrow sliver of the channel (hint reveals
 * only), since it's the only place that has both the button press AND the
 * before/after round state needed to know which letter was revealed.
 *
 * **Deriving the revealed letter — diff, not re-run.** `handleGuess` (in
 * Play) can safely re-run the pure `guessLetter` function to *read* an
 * outcome ahead of the hook applying it for real, because a guess's input
 * (the letter) is fully known in advance. A hint has no such input: which
 * letter `revealHintLetter` reveals depends on `useGameRound`'s own internal
 * `rand` seam, never exposed to callers — re-running it here with a
 * different `rand()` call could legitimately pick a *different* letter than
 * the one the hook's real state transition will use. So instead: `onPress`
 * snapshots `round.guessed` into `prevGuessedRef` and arms `pendingRef`,
 * then calls `onHint()`. `useGameRound`'s state update lands on a LATER
 * render (its own `setRound` call, not synchronous with this press), which
 * this component observes via a `useEffect` keyed on `round` — by
 * construction, `round` only ever changes identity when `useGameRound`
 * actually applies a new state (a fresh pick, a guess, or a hint — never a
 * no-op), so the effect diffs `round.guessed` against the snapshot to find
 * the single newly-guessed letter. `pendingRef` scopes that diff to hint
 * presses specifically — a plain keyboard guess also changes
 * `round.guessed`, but `Play`'s own `handleGuess` already announces that
 * case synchronously (via its own pure re-run), so this must not
 * double-announce a `round` change it didn't cause.
 *
 * **Hint-ends-the-round edge case.** Revealing the last unrevealed letter is
 * a legitimate way to WIN via a hint (a hint never adds a wrong guess, so it
 * can never LOSE the round). If the diff lands on a round that's no longer
 * `'playing'`, the result announcement (`buildResultAnnouncement`) takes
 * over instead of the hint announcement — mirroring `handleGuess`'s own
 * "never both" routing between per-guess and result announcements — since
 * otherwise a hint-triggered win would get an oddly-timed "Hint — X
 * revealed" and no spoken result at all.
 *
 * Disabled (and visually dimmed) once `hintUsed` is true OR the round has
 * already ended: `useGameRound` exposes no "hints remaining" counter, just
 * the one-shot `hintUsed` boolean, so a used hint stays used for the rest of
 * the round; a finished round has nothing left to reveal either way.
 */
export function RevealLetterButton({ round, hintUsed, onHint }: RevealLetterButtonProps): React.JSX.Element {
  const disabled = hintUsed || round.status !== 'playing';
  const prevGuessedRef = useRef<string[]>(round.guessed);
  const pendingRef = useRef(false);

  useEffect(() => {
    if (pendingRef.current) {
      pendingRef.current = false;
      const prev = prevGuessedRef.current;
      const revealedLetter = round.guessed.find((letter) => !prev.includes(letter));
      if (revealedLetter) {
        const message = round.status === 'playing' ? buildHintAnnouncement(revealedLetter) : buildResultAnnouncement(round);
        AccessibilityInfo.announceForAccessibility(message);
      }
    }
    prevGuessedRef.current = round.guessed;
  }, [round]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Reveal a letter"
      disabled={disabled}
      onPress={() => {
        pendingRef.current = true;
        onHint();
      }}
      style={[styles.button, disabled ? styles.disabled : null]}
    >
      <Text style={styles.label}>Reveal a letter</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    // >=44pt minimum touch target (H global constraints §4 a11y).
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: tokens.color.gold,
  },
  // Dimmed when disabled — layered on top of `Pressable`'s own
  // `accessibilityState.disabled` (set automatically from the `disabled`
  // prop), not a color-only signal on its own (§4 a11y).
  disabled: {
    opacity: 0.5,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: tokens.color.gold,
  },
});
