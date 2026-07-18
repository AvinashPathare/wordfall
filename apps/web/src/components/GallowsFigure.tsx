import type { CSSProperties } from 'react';
import gallows from '@wordfall/design-tokens/gallows.json';
import styles from './GallowsFigure.module.css';

export interface GallowsFigureProps {
  wrongCount: number;
}

const TOTAL_STROKES = gallows.strokes.length;

/**
 * The hangman figure (§ G0 gallows asset pipeline — `dist/gallows.json`
 * ships the frame plus six named, pre-measured strokes in a fixed build
 * order: head, torso, arm-l, arm-r, leg-l, legs-face). The frame (post and
 * beam) is always fully drawn; strokes appear one per wrong guess in that
 * order, so `legs-face` — which bundles the face details onto the last
 * stroke — only appears at the final, 6th wrong guess.
 *
 * Only the most recently added stroke plays the "draw-on" animation
 * (stroke-dasharray / stroke-dashoffset seeded from the JSON's measured
 * `length`, § stroke token = 500ms); every earlier stroke renders fully
 * drawn and static, so a re-render for an unrelated reason (e.g. a letter
 * reveal) never replays an old stroke.
 */
export function GallowsFigure({ wrongCount }: GallowsFigureProps): React.JSX.Element {
  const visibleCount = Math.max(0, Math.min(wrongCount, TOTAL_STROKES));
  const newestIndex = visibleCount - 1;

  return (
    <svg
      viewBox={gallows.viewBox}
      role="img"
      aria-label={`${visibleCount} of ${TOTAL_STROKES} wrong guesses`}
      className={styles.figure}
    >
      {gallows.frame.map((segment, index) => (
        <path key={`frame-${index}`} d={segment.d} className={styles.frame} />
      ))}
      {gallows.strokes.slice(0, visibleCount).map((stroke, index) => {
        const isNewest = index === newestIndex;
        const style: CSSProperties = isNewest
          ? ({
              '--stroke-len': stroke.length,
              strokeDasharray: stroke.length,
              strokeDashoffset: stroke.length,
            } as CSSProperties)
          : { strokeDasharray: stroke.length, strokeDashoffset: 0 };

        return (
          <path
            key={stroke.id}
            data-testid={`gallows-stroke-${stroke.id}`}
            d={stroke.d}
            className={isNewest ? `${styles.stroke} ${styles.drawOn}` : styles.stroke}
            style={style}
          />
        );
      })}
    </svg>
  );
}
