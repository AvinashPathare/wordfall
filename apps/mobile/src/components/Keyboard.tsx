import { StyleSheet, View } from 'react-native';
import { KeyCap, type KeyCapState } from './KeyCap';

export interface KeyboardProps {
  guessed: string[];
  wrongGuesses: string[];
  onGuess: (letter: string) => void;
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
 * wrong"). Mirrors apps/web's Keyboard.
 *
 * Deliberately NOT wrapped in an `accessible` container (unlike
 * `WordBoard`'s board summary — see that file's comment): every `KeyCap` is
 * itself an interactive `Pressable` (accessible by default) that must stay
 * individually reachable and individually labelled by a screen reader —
 * collapsing this container the way `WordBoard` collapses its decorative
 * letter cells would make the keyboard unusable for a screen reader user.
 */
export function Keyboard({ guessed, wrongGuesses, onGuess }: KeyboardProps): React.JSX.Element {
  return (
    <View testID="keyboard" style={styles.keyboard}>
      {ALPHABET.map((letter) => (
        <KeyCap key={letter} letter={letter} state={stateFor(letter, guessed, wrongGuesses)} onPress={onGuess} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  keyboard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
});
