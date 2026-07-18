import type { Ref } from 'react';
import type { Cell } from '@wordfall/game-core';
import { LetterSlot } from './LetterSlot';
import styles from './WordBoard.module.css';

export interface WordBoardProps {
  words: Cell[][];
  boardRef?: Ref<HTMLDivElement>;
}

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
 * The hangman board (§3 game-core `RoundState.words`). Renders one
 * `word-group` container per space-separated word; each group is
 * unbreakable (F-PLAY-03 — the board wraps *between* groups, never inside
 * one), while the board itself wraps freely between groups.
 */
export function WordBoard({ words, boardRef }: WordBoardProps): React.JSX.Element {
  return (
    <div ref={boardRef} className={styles.board} role="group" aria-label={summaryLabel(words)}>
      {words.map((group, groupIndex) => (
        <div key={groupIndex} data-testid="word-group" className={styles.group}>
          {group.map((cell, cellIndex) => (
            <LetterSlot key={cellIndex} cell={cell} />
          ))}
        </div>
      ))}
    </div>
  );
}
