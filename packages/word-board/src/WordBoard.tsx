import { useEffect, useRef, type Ref } from 'react';
import type { Cell } from '@wordfall/game-core';
import { LetterSlot } from './LetterSlot';
import styles from './WordBoard.module.css';

export interface WordBoardProps {
  words: Cell[][];
  boardRef?: Ref<HTMLDivElement>;
  /**
   * Gates the "one letter left" pulse independently of the letter count
   * itself (§ G4 review Fix 1b — defense in depth alongside the
   * `whenAnimationsSettle` infinite-animation filter in `lib/animations.ts`).
   * A dead round has no business pulsing: without this, a player who loses
   * their last life while down to one distinct unrevealed letter keeps
   * seeing the board pulse (WordBoard has no notion of round status on its
   * own) even after `Play` passes `pulseEnabled={false}` for a non-`playing`
   * round. Defaults to `true` so every existing caller keeps pulsing.
   */
  pulseEnabled?: boolean;
}

const REVEAL_STAGGER_MS = 40;

/**
 * Summary label (§4 a11y): `"<n> letters, <m> words[, <X> revealed]"`.
 * `n` counts only `letter` cells (punct is pre-filled, not part of the
 * puzzle); the optional trailing segment lists the distinct revealed letters
 * (alphabetical — the cells themselves carry no guess-order information),
 * joined by ", ".
 */
function summaryLabel(words: Cell[][]): string {
  const cells = words.flat();
  const letters = cells.filter((cell) => cell.kind === 'letter');
  const revealedLetters = Array.from(
    new Set(letters.filter((cell) => cell.revealed).map((cell) => cell.char))
  ).sort();

  const base = `${letters.length} letters, ${words.length} words`;
  return revealedLetters.length > 0 ? `${base}, ${revealedLetters.join(', ')} revealed` : base;
}

/**
 * Distinct unrevealed letters remaining (§ G3b brief step 2, "one letter
 * left"). Counts distinct *characters*, not cells — a letter occurring at
 * several still-hidden positions counts once.
 */
function distinctUnrevealedLetterCount(words: Cell[][]): number {
  const unrevealed = new Set(
    words
      .flat()
      .filter((cell) => cell.kind === 'letter' && !cell.revealed)
      .map((cell) => cell.char)
  );
  return unrevealed.size;
}

/**
 * The hangman board (§3 game-core `RoundState.words`). Renders one
 * `word-group` container per space-separated word; each group is
 * unbreakable (F-PLAY-03 — the board wraps *between* groups, never inside
 * one), while the board itself wraps freely between groups.
 */
export function WordBoard({ words, boardRef, pulseEnabled = true }: WordBoardProps): React.JSX.Element {
  // Reveal cascade (§ G3b brief step 2): a single guess can reveal several
  // cells at once (every occurrence of the guessed letter). Each *newly*
  // revealed cell — one that wasn't revealed as of the previous render —
  // gets a staggered `animation-delay` (orderIndex * 40ms, board reading
  // order) on its one-shot pop animation.
  //
  // `previousWordsRef` is only ever written by the effect below, which
  // commits *after* this render's JSX (including the cascade computation
  // right here) has already been produced — so during this render,
  // `previousWordsRef.current` still holds the *previous* commit's `words`,
  // which is exactly the "what was revealed before this guess landed"
  // comparison needed. A freshly started round always begins with every
  // letter cell `revealed: false`, so this never misfires across an
  // unrelated round change (nothing to newly-reveal at zero).
  const previousWordsRef = useRef<Cell[][] | null>(null);
  const previous = previousWordsRef.current;

  let cascadeIndex = 0;
  const revealDelays: Array<Array<number | undefined>> = words.map((group, groupIndex) =>
    group.map((cell, cellIndex) => {
      if (cell.kind !== 'letter' || !cell.revealed) {
        return undefined;
      }
      const wasRevealed = previous?.[groupIndex]?.[cellIndex]?.revealed ?? false;
      if (wasRevealed) {
        return undefined;
      }
      const delay = cascadeIndex * REVEAL_STAGGER_MS;
      cascadeIndex += 1;
      return delay;
    })
  );

  useEffect(() => {
    previousWordsRef.current = words;
  });

  const pulse = pulseEnabled && distinctUnrevealedLetterCount(words) === 1;
  const boardClassName = pulse ? `${styles.board} ${styles.pulse}` : styles.board;

  return (
    <div ref={boardRef} className={boardClassName} role="group" aria-label={summaryLabel(words)}>
      {words.map((group, groupIndex) => (
        <div key={groupIndex} data-testid="word-group" className={styles.group}>
          {group.map((cell, cellIndex) => (
            <LetterSlot key={cellIndex} cell={cell} revealDelayMs={revealDelays[groupIndex]?.[cellIndex]} />
          ))}
        </div>
      ))}
    </div>
  );
}
