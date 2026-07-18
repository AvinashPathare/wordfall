import { normalizeWord } from './normalize';
import type { RoundState, Cell } from './types';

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
