import styles from './LivesHearts.module.css';

export interface LivesHeartsProps {
  maxWrong: number;
  livesLeft: number;
}

/**
 * Lives remaining, as `maxWrong` hearts with `livesLeft` of them filled.
 * The individual heart glyphs are decorative (`aria-hidden`) — the whole
 * group instead exposes one accessible "<livesLeft> of <maxWrong> lives
 * remaining" summary, which also updates automatically for anyone using a
 * screen reader since it's the element's accessible name.
 */
export function LivesHearts({ maxWrong, livesLeft }: LivesHeartsProps): React.JSX.Element {
  const hearts = Array.from({ length: maxWrong }, (_, index) => index < livesLeft);

  return (
    <div className={styles.hearts} role="img" aria-label={`${livesLeft} of ${maxWrong} lives remaining`}>
      {hearts.map((filled, index) => (
        <span key={index} aria-hidden="true" className={filled ? styles.filled : styles.empty}>
          ♥
        </span>
      ))}
    </div>
  );
}
