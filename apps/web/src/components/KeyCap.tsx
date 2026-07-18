import styles from './KeyCap.module.css';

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
 * correct / wrong"). Once a letter has been guessed (correct or wrong) the
 * key disables itself — re-guessing it would be a no-op in game-core anyway
 * (`guessLetter`'s `duplicate` outcome), so disabling here keeps that a
 * UI-level no-op too, not just a silent state no-op. Wrong keys are dimmed
 * *and* struck through (`.wrong` + `.strike`) — never color-only.
 */
export function KeyCap({ letter, state, onPress }: KeyCapProps): React.JSX.Element {
  const disabled = state !== 'default';
  const className = [
    styles.key,
    state === 'correct' ? styles.correct : null,
    state === 'wrong' ? styles.wrong : null,
    state === 'wrong' ? styles.strike : null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      aria-label={`Letter ${letter} — ${STATE_LABEL[state]}`}
      onClick={() => onPress(letter)}
    >
      {letter}
    </button>
  );
}
