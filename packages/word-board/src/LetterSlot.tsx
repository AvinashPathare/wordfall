import type { CSSProperties } from 'react';
import type { Cell } from '@wordfall/game-core';
import styles from './LetterSlot.module.css';

export interface LetterSlotProps {
  cell: Cell;
  /**
   * Reveal-cascade stagger (§ G3b brief step 2): when a single guess reveals
   * multiple slots at once, `WordBoard` assigns each *newly* revealed slot a
   * `orderIndex * 40ms` delay (board reading order) so the pop animation
   * cascades instead of popping in all at once. Undefined for slots that
   * aren't part of the latest reveal (including already-revealed slots from
   * an earlier guess, and unrevealed/punct slots).
   */
  revealDelayMs?: number | undefined;
}

/**
 * A single board cell (§ WordBoard). Punct cells (`-`/`'`) are pre-filled and
 * unguessable, so they're always visible and taken out of the a11y tree
 * (`aria-hidden`) rather than announced as a "letter". Unrevealed letter
 * cells render a visual mask but expose their own accessible label — the
 * mask glyph itself is never meaningful to a screen reader.
 */
export function LetterSlot({ cell, revealDelayMs }: LetterSlotProps): React.JSX.Element {
  if (cell.kind === 'punct') {
    return (
      <span className={styles.slot} aria-hidden="true">
        {cell.char}
      </span>
    );
  }

  if (cell.revealed) {
    const style: CSSProperties | undefined =
      revealDelayMs !== undefined ? { animationDelay: `${revealDelayMs}ms` } : undefined;
    return (
      <span className={`${styles.slot} ${styles.revealed}`} data-letter={cell.char} style={style}>
        {cell.char}
      </span>
    );
  }

  return (
    <span className={`${styles.slot} ${styles.hidden}`} aria-label="hidden letter">
      _
    </span>
  );
}
