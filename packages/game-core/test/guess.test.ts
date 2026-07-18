import { describe, it, expect } from 'vitest';
import { startRound, guessLetter, remainingLives } from '../src/round';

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
  it('exact-6-miss loss (the prototype regression case)', () => {
    let s = startRound({ id: 'w', text: 'CAT' });
    for (const l of ['B', 'D', 'E', 'F', 'G']) s = guessLetter(s, l).state;
    expect(s.status).toBe('playing');           // 5 wrong: still alive
    s = guessLetter(s, 'H').state;
    expect(s.status).toBe('lost');              // 6th wrong: dead, not before
    expect(s.wrongGuesses).toHaveLength(6);
  });
  it('duplicate guesses silently ignored, no penalty (F-PLAY-04)', () => {
    let s = guessLetter(startRound({ id: 'w', text: 'CAT' }), 'Z').state;
    const r = guessLetter(s, 'z');
    expect(r.outcome).toBe('duplicate');
    expect(r.state).toBe(s);                    // same reference: nothing changed
  });
  it('guesses after round over are ignored', () => {
    let s = startRound({ id: 'w', text: 'CAT' });
    for (const l of ['B', 'D', 'E', 'F', 'G', 'H']) s = guessLetter(s, l).state;
    expect(s.status).toBe('lost');
    const lostState = s;
    const r = guessLetter(lostState, 'X');
    expect(r.outcome).toBe('ignored');
    expect(r.state).toBe(lostState);            // same reference: nothing changed
  });
  it('non A–Z input ignored', () => expect(guessLetter(startRound({ id: 'w', text: 'CAT' }), '3').outcome).toBe('ignored'));
  it('remainingLives tracks lives left', () => {
    let s = startRound({ id: 'w', text: 'CAT' });
    expect(remainingLives(s)).toBe(6);
    s = guessLetter(s, 'B').state;
    expect(remainingLives(s)).toBe(5);
    for (const l of ['D', 'E', 'F', 'G']) s = guessLetter(s, l).state;
    s = guessLetter(s, 'H').state;
    expect(s.status).toBe('lost');
    expect(remainingLives(s)).toBe(0);
  });
});
