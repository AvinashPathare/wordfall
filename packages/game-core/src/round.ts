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
  if (state.status !== 'playing') {
    return { state, outcome: 'ignored' };
  }

  const letter = rawLetter.toUpperCase();
  if (!/^[A-Z]$/.test(letter)) {
    return { state, outcome: 'ignored' };
  }

  if (state.guessed.includes(letter)) {
    return { state, outcome: 'duplicate' };
  }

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

  const wrongGuesses = [...state.wrongGuesses, letter];
  const lost = wrongGuesses.length >= state.maxWrong;
  return {
    state: { ...state, words, guessed: [...state.guessed, letter], wrongGuesses, status: lost ? 'lost' : state.status },
    outcome: 'wrong',
  };
}

export function remainingLives(state: RoundState): number {
  return state.maxWrong - state.wrongGuesses.length;
}

export function revealHintLetter(state: RoundState, rand: () => number = Math.random): GuessResult {
  if (state.status !== 'playing') {
    return { state, outcome: 'ignored' };
  }

  const candidates = [...new Set(
    state.words.flat()
      .filter(cell => cell.kind === 'letter' && !cell.revealed)
      .map(cell => cell.char),
  )].sort();

  if (candidates.length === 0) {
    return { state, outcome: 'ignored' };
  }

  const chosen = candidates[Math.floor(rand() * candidates.length)]!;
  return guessLetter(state, chosen);
}
