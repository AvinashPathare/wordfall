import { describe, it, expect } from 'vitest';
import { startRound, guessLetter, revealHintLetter, remainingLives } from '../src/round';

describe('revealHintLetter', () => {
  it('reveals exactly one distinct letter as a normal correct guess, no life lost', () => {
    const s = startRound({ id: 'w', text: 'BANANA' });
    const { state, outcome } = revealHintLetter(s, () => 0);
    expect(outcome).toBe('correct');
    expect(state.guessed).toHaveLength(1);
    const revealedLetters = new Set(
      state.words.flat().filter(c => c.revealed && c.kind === 'letter').map(c => c.char),
    );
    expect(revealedLetters.size).toBe(1);
    expect(state.guessed).toContain([...revealedLetters][0]);
    expect(state.wrongGuesses).toHaveLength(0);
    expect(remainingLives(state)).toBe(6);
  });

  it('is deterministic via injected rand: rand=0 picks alphabetically first unrevealed letter', () => {
    // BANANA -> distinct unrevealed letters sorted: A, B, N
    const s = startRound({ id: 'w', text: 'BANANA' });
    const { state } = revealHintLetter(s, () => 0);
    expect(state.guessed).toEqual(['A']);
  });

  it('is deterministic via injected rand: rand near 1 picks alphabetically last unrevealed letter', () => {
    // BANANA -> distinct unrevealed letters sorted: A, B, N
    const s = startRound({ id: 'w', text: 'BANANA' });
    const { state } = revealHintLetter(s, () => 0.999);
    expect(state.guessed).toEqual(['N']);
  });

  it('deduplicates candidates: rand=0.4 picks middle element from deduped set', () => {
    // BANANA has letters [B,A,N,A,N,A]
    // Deduped & sorted: [A, B, N] (length 3)
    // Non-deduped sorted: [A, A, A, B, N, N] (length 6)
    // With rand=0.4: deduped → floor(0.4*3)=1 → 'B', non-deduped → floor(0.4*6)=2 → 'A'
    const s = startRound({ id: 'w', text: 'BANANA' });
    const { state } = revealHintLetter(s, () => 0.4);
    expect(state.guessed).toEqual(['B']);
  });

  it('can win the round when exactly one distinct letter remains', () => {
    let s = startRound({ id: 'w', text: 'CAT' });
    s = guessLetter(s, 'C').state;
    s = guessLetter(s, 'A').state;
    expect(s.status).toBe('playing');
    const { state, outcome } = revealHintLetter(s, () => 0);
    expect(outcome).toBe('correct');
    expect(state.status).toBe('won');
    expect(state.wrongGuesses).toHaveLength(0);
  });

  it('is ignored when the round is already over, returning the same state reference', () => {
    let s = startRound({ id: 'w', text: 'CAT' });
    for (const l of ['B', 'D', 'E', 'F', 'G', 'H']) s = guessLetter(s, l).state;
    expect(s.status).toBe('lost');
    const lostState = s;
    const r = revealHintLetter(lostState, () => 0);
    expect(r.outcome).toBe('ignored');
    expect(r.state).toBe(lostState);
  });

  it('never costs a life, and no unrevealed letters yields ignored with same reference', () => {
    let s = startRound({ id: 'w', text: 'CAT' });
    s = guessLetter(s, 'C').state;
    s = guessLetter(s, 'A').state;
    s = revealHintLetter(s, () => 0).state; // reveals T, wins
    expect(s.status).toBe('won');
    const wonState = s;
    const r = revealHintLetter(wonState, () => 0);
    expect(r.outcome).toBe('ignored');
    expect(r.state).toBe(wonState);
    expect(r.state.wrongGuesses).toHaveLength(0);
  });
});
