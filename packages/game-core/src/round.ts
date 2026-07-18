import { normalizeWord } from './normalize';
import type { RoundState, Cell, GuessResult } from './types';

export function startRound(word: { id: string; text: string }, config?: { maxWrong?: number }): RoundState {
  const answer = normalizeWord(word.text);
  const words: Cell[][] = answer.split(' ').map(group =>
    [...group].map(ch => /[A-Z]/.test(ch)
      ? { char: ch, kind: 'letter', revealed: false }
      : { char: ch, kind: 'punct', revealed: true }),
  );
  return { wordId: word.id, answer, words, guessed: [], wrongGuesses: [],
           maxWrong: config?.maxWrong ?? 6, status: 'playing' };
}

export function guessLetter(state: RoundState, rawLetter: string): GuessResult {
  const letter = rawLetter.toUpperCase();
  const isMatch = (cell: Cell): boolean => cell.kind === 'letter' && cell.char === letter;
  const words = state.words.map(group =>
    group.map(cell => (isMatch(cell) ? { ...cell, revealed: true } : cell)),
  );

  if (words.flat().some(isMatch)) {
    const guessed = [...state.guessed, letter];
    const won = words.flat().every(cell => cell.kind !== 'letter' || cell.revealed);
    return {
      state: { ...state, words, guessed, status: won ? 'won' : state.status },
      outcome: 'correct',
    };
  }

  return {
    state: { ...state, words, guessed: [...state.guessed, letter], wrongGuesses: [...state.wrongGuesses, letter] },
    outcome: 'wrong',
  };
}
