import styles from './HintLine.module.css';

export interface HintLineProps {
  hint: string;
}

/**
 * The current word's hint text (`UseGameRoundResult.hint`). `aria-live`
 * carries the §4 "guesses/results announced" requirement for this specific
 * piece of state: the hint text changes on every new round, and a polite
 * live region means that change is announced without stealing focus.
 */
export function HintLine({ hint }: HintLineProps): React.JSX.Element {
  return (
    <p className={styles.hint} aria-live="polite">
      {hint ? `Hint: ${hint}` : ''}
    </p>
  );
}
