import type { Cell } from '@wordfall/game-core';
import styles from './LetterSlot.module.css';

export interface LetterSlotProps {
  cell: Cell;
}

/**
 * A single board cell (§ WordBoard). Punct cells (`-`/`'`) are pre-filled and
 * unguessable, so they're always visible and taken out of the a11y tree
 * (`aria-hidden`) rather than announced as a "letter". Unrevealed letter
 * cells render a visual mask but expose their own accessible label — the
 * mask glyph itself is never meaningful to a screen reader.
 */
export function LetterSlot({ cell }: LetterSlotProps): React.JSX.Element {
  if (cell.kind === 'punct') {
    return (
      <span className={styles.slot} aria-hidden="true">
        {cell.char}
      </span>
    );
  }

  if (cell.revealed) {
    return (
      <span className={`${styles.slot} ${styles.revealed}`} data-letter={cell.char}>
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
