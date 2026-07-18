import { describe, it, expect } from 'vitest';
import { startRound, guessLetter } from '../src/round';

describe('guessLetter', () => {
  it('reveals every occurrence, case-insensitive', () => {
    let s = startRound({ id: 'w', text: 'BANANA' });
    const { state, outcome } = guessLetter(s, 'a');
    expect(outcome).toBe('correct');
    expect(state.words[0]!.filter(c => c.revealed)).toHaveLength(3);
    expect(state.wrongGuesses).toHaveLength(0);
  });
  it('wins when all letter cells revealed — punct never required', () => {
    let s = startRound({ id: 'w', text: 'WALL-E' });
    for (const l of ['W', 'A', 'L', 'E']) s = guessLetter(s, l).state;
    expect(s.status).toBe('won');
  });
  it('does not mutate the input state', () => {
    const s = startRound({ id: 'w', text: 'CAT' });
    guessLetter(s, 'C');
    expect(s.guessed).toHaveLength(0);
  });
});
