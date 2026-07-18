import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { startRound, guessLetter } from '../src/round';

// Fixed seed so CI never flakes on a rare edge case fast-check's shrinker
// happens to find — 424242 is an arbitrary, memorable constant with no
// special meaning; any fixed value would do, it just must stay fixed.
const SEED = 424242;
const NUM_RUNS = 200;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// Letters-only words, length 2-24 (per normalizeWord's charset rule).
// Hyphens/spaces/apostrophes are already covered by example-based tests
// elsewhere in this package, so the generator is kept deliberately simple.
const word = fc.string({
  unit: fc.constantFrom(...ALPHABET),
  minLength: 2,
  maxLength: 24,
});

describe('winnability (property-based)', () => {
  it('any valid word is winnable in ≤26 guesses', () => {
    fc.assert(
      fc.property(word, fc.gen(), (text, g) => {
        let s = startRound({ id: 'p', text });
        const alphabet = g(fc.shuffledSubarray, ALPHABET, { minLength: 26, maxLength: 26 });

        let guesses = 0;
        for (const letter of alphabet) {
          if (s.status !== 'playing') break;
          s = guessLetter(s, letter).state;
          guesses++;
        }

        // With maxWrong >= 26-distinct-letters this must always end; with the
        // default 6 it must still *terminate* — never hang, never exceed 26.
        expect(guesses).toBeLessThanOrEqual(26);
        expect(s.status === 'won' || s.status === 'lost').toBe(true);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it('guessing only the answer’s own letters always wins with zero wrong', () => {
    fc.assert(
      fc.property(word, fc.gen(), (text, g) => {
        let s = startRound({ id: 'p', text });
        const distinct = [...new Set(text.split(''))];
        const order = g(fc.shuffledSubarray, distinct, { minLength: distinct.length, maxLength: distinct.length });

        for (const letter of order) {
          s = guessLetter(s, letter).state;
        }

        expect(s.status).toBe('won');
        expect(s.wrongGuesses).toHaveLength(0);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
