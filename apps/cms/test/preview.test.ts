import { describe, expect, it } from 'vitest';
import { startRound } from '@wordfall/game-core';
import { revealNextLetter, revealSequence } from '../src/lib/preview';

/**
 * E7 (F-CMS-06) preview logic: pure functions the in-CMS word preview
 * builds on. `revealSequence` derives the reveal-next-letter step order;
 * `revealNextLetter` advances one `RoundState` by simulating exactly one
 * more correct guess drawn from that sequence. Kept pure and DB-free (unlike
 * every other cms/test/*.test.ts, which exercises a real pglite DB) so the
 * client island built on top of these can stay a thin, easily-reasoned-about
 * wrapper — see the island's own doc comment.
 */
describe('revealSequence', () => {
  it('distinct letters only, in first-appearance reading order', () => {
    expect(revealSequence('CAT')).toEqual(['C', 'A', 'T']);
  });

  it('a repeated letter appears once, at its first position', () => {
    expect(revealSequence('LETTER')).toEqual(['L', 'E', 'T', 'R']);
  });

  it('multi-word answers read left to right across the space, punctuation excluded', () => {
    expect(revealSequence("STAR WARS")).toEqual(['S', 'T', 'A', 'R', 'W']);
    expect(revealSequence("O'BRIEN")).toEqual(['O', 'B', 'R', 'I', 'E', 'N']);
  });

  it('empty answer yields an empty sequence', () => {
    expect(revealSequence('')).toEqual([]);
  });
});

describe('revealNextLetter', () => {
  it('reveals exactly one new distinct letter per call, as a correct guess', () => {
    let round = startRound({ id: 'w1', text: 'CAT' });
    expect(round.guessed).toEqual([]);

    round = revealNextLetter(round);
    expect(round.guessed).toEqual(['C']);
    expect(round.wrongGuesses).toEqual([]);
    expect(round.status).toBe('playing');

    round = revealNextLetter(round);
    expect(round.guessed).toEqual(['C', 'A']);
  });

  it('the underlying board cells reflect each reveal exactly as guessLetter would', () => {
    let round = startRound({ id: 'w1', text: 'CAT' });
    round = revealNextLetter(round);

    const revealed = round.words.flat().filter((cell) => cell.kind === 'letter' && cell.revealed);
    expect(revealed.map((cell) => cell.char)).toEqual(['C']);
  });

  it('the final call reveals the last distinct letter and the round transitions to won', () => {
    let round = startRound({ id: 'w1', text: 'CAT' });
    round = revealNextLetter(round);
    round = revealNextLetter(round);
    expect(round.status).toBe('playing');

    round = revealNextLetter(round);
    expect(round.status).toBe('won');
    expect(round.words.flat().every((cell) => cell.kind !== 'letter' || cell.revealed)).toBe(true);
  });

  it('is a no-op once every distinct letter has been revealed (never throws, never re-guesses)', () => {
    let round = startRound({ id: 'w1', text: 'CAT' });
    round = revealNextLetter(round);
    round = revealNextLetter(round);
    round = revealNextLetter(round);
    expect(round.status).toBe('won');

    const finished = round;
    round = revealNextLetter(round);
    expect(round).toEqual(finished);
  });

  it('is a no-op on an already-ended round even if it never reached won (defensive — preview rounds only ever end via won here, but the guard is status-based, not sequence-based)', () => {
    const round = startRound({ id: 'w1', text: 'CAT' });
    const lost = { ...round, status: 'lost' as const };

    expect(revealNextLetter(lost)).toEqual(lost);
  });

  it('never wrong-guesses: wrongGuesses stays empty across a full reveal sequence, regardless of word', () => {
    let round = startRound({ id: 'w1', text: "O'BRIEN" });
    for (let i = 0; i < 10; i += 1) {
      round = revealNextLetter(round);
    }
    expect(round.wrongGuesses).toEqual([]);
    expect(round.status).toBe('won');
  });
});
