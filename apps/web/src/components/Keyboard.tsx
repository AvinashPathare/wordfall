import { KeyCap, type KeyCapState } from './KeyCap';
import styles from './Keyboard.module.css';

export interface KeyboardProps {
  guessed: string[];
  wrongGuesses: string[];
  onGuess: (letter: string) => void;
  /** Folded G3a-review item — see `KeyCap`'s `pressed` prop. */
  pressedLetter?: string | null | undefined;
  onPressedAnimationEnd?: (() => void) | undefined;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

function stateFor(letter: string, guessed: string[], wrongGuesses: string[]): KeyCapState {
  if (wrongGuesses.includes(letter)) {
    return 'wrong';
  }
  if (guessed.includes(letter)) {
    return 'correct';
  }
  return 'default';
}

/**
 * The full on-screen A-Z keyboard, driven entirely by `RoundState.guessed` /
 * `wrongGuesses` (§3 game-core — `guessed` holds every guessed letter,
 * `wrongGuesses` the subset that missed, so "correct" is "guessed but not
 * wrong").
 */
export function Keyboard({
  guessed,
  wrongGuesses,
  onGuess,
  pressedLetter = null,
  onPressedAnimationEnd,
}: KeyboardProps): React.JSX.Element {
  return (
    <div className={styles.keyboard} role="group" aria-label="Keyboard">
      {ALPHABET.map((letter) => (
        <KeyCap
          key={letter}
          letter={letter}
          state={stateFor(letter, guessed, wrongGuesses)}
          onPress={onGuess}
          pressed={letter === pressedLetter}
          onAnimationEnd={onPressedAnimationEnd}
        />
      ))}
    </div>
  );
}
