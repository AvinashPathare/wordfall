import { useEffect, useRef } from 'react';
import type { RoundState } from '@wordfall/game-core';
import { buildResultAnnouncement } from '../lib/announcements';
import { buildHintAnnouncement } from '../lib/hint-announcement';
import styles from './RevealLetterButton.module.css';

export interface RevealLetterButtonProps {
  round: RoundState;
  hintUsed: boolean;
  onHint: () => void;
  /**
   * The single shared `<p role="status" aria-live="polite">` region `Play`
   * already renders (its own `announcement` state setter) — this component
   * never owns a live region of its own; see this file's own doc comment
   * for why funneling through the SAME channel `handleGuess` uses is what
   * keeps "exactly one announcement per round end" true.
   */
  onAnnounce: (message: string) => void;
}

/**
 * "Reveal a letter" hint button (G7) — ports apps/mobile's
 * `RevealLetterButton` (H7) 1:1, swapping RN's imperative
 * `AccessibilityInfo.announceForAccessibility` channel for web's single
 * shared `aria-live="polite"` region (`onAnnounce`, wired from `Play`'s own
 * `handleGuess`-adjacent `setAnnouncement`). Calls `useGameRound`'s own
 * `useHint()` (passed in as `onHint` — `screens/Play.tsx` wires the hook's
 * real function straight through).
 *
 * **Deriving the revealed letter — diff, not re-run.** `handleGuess` (in
 * Play) can safely re-run the pure `guessLetter` function to *read* an
 * outcome ahead of the hook applying it for real, because a guess's input
 * (the letter) is fully known in advance. A hint has no such input: which
 * letter `revealHintLetter` reveals depends on `useGameRound`'s own internal
 * `rand` seam, never exposed to callers — re-running it here with a
 * different `rand()` call could legitimately pick a *different* letter than
 * the one the hook's real state transition will use. So instead: `onClick`
 * snapshots `round.guessed` into `prevGuessedRef` and arms `pendingRef`,
 * then calls `onHint()`. `useGameRound`'s state update lands on a LATER
 * render (its own `setRound` call, not synchronous with this click), which
 * this component observes via a `useEffect` keyed on `round` — by
 * construction, `round` only ever changes identity when `useGameRound`
 * actually applies a new state (a fresh pick, a guess, or a hint — never a
 * no-op), so the effect diffs `round.guessed` against the snapshot to find
 * the single newly-guessed letter. `pendingRef` scopes that diff to hint
 * clicks specifically — a plain keyboard guess also changes `round.guessed`,
 * but `Play`'s own `handleGuess` already announces that case synchronously
 * (via its own pure re-run), so this must not double-announce a `round`
 * change it didn't cause.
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
 * the round; a finished round has nothing left to reveal either way. The
 * native `disabled` attribute (same discipline as `KeyCap`) conveys the
 * unavailable state to assistive tech on its own — no separate reason
 * string is layered on top, mirroring mobile's own single
 * `accessibilityLabel`.
 */
export function RevealLetterButton({ round, hintUsed, onHint, onAnnounce }: RevealLetterButtonProps): React.JSX.Element {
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
        onAnnounce(message);
      }
    }
    prevGuessedRef.current = round.guessed;
  }, [round, onAnnounce]);

  return (
    <button
      type="button"
      className={styles.button}
      disabled={disabled}
      onClick={() => {
        pendingRef.current = true;
        onHint();
      }}
    >
      Reveal a letter
    </button>
  );
}
