import { describe, expect, it } from 'vitest';
import type { RoundState } from '@wordfall/game-core';
import { buildGuessAnnouncement, buildResultAnnouncement } from '../src/lib/announcements';

/**
 * Pure aria-live announcement builders (§ G3b brief step 3). Exact string
 * formats are pinned verbatim here per the brief; `state` in every fixture
 * below is the RoundState *after* the guess that's being announced landed.
 */
function roundState(overrides: Partial<RoundState>): RoundState {
  return {
    wordId: 'w-1',
    answer: 'STAR WARS',
    words: [
      [
        { char: 'S', kind: 'letter', revealed: false },
        { char: 'T', kind: 'letter', revealed: false },
        { char: 'A', kind: 'letter', revealed: false },
        { char: 'R', kind: 'letter', revealed: false },
      ],
      [
        { char: 'W', kind: 'letter', revealed: false },
        { char: 'A', kind: 'letter', revealed: false },
        { char: 'R', kind: 'letter', revealed: false },
        { char: 'S', kind: 'letter', revealed: false },
      ],
    ],
    guessed: [],
    wrongGuesses: [],
    maxWrong: 6,
    status: 'playing',
    ...overrides,
  };
}

describe('buildGuessAnnouncement', () => {
  it('correct: "Correct — A appears 2 times" (A appears twice in STAR WARS)', () => {
    const state = roundState({
      guessed: ['A'],
      words: [
        [
          { char: 'S', kind: 'letter', revealed: false },
          { char: 'T', kind: 'letter', revealed: false },
          { char: 'A', kind: 'letter', revealed: true },
          { char: 'R', kind: 'letter', revealed: false },
        ],
        [
          { char: 'W', kind: 'letter', revealed: false },
          { char: 'A', kind: 'letter', revealed: true },
          { char: 'R', kind: 'letter', revealed: false },
          { char: 'S', kind: 'letter', revealed: false },
        ],
      ],
    });

    expect(buildGuessAnnouncement('correct', 'A', state)).toBe('Correct — A appears 2 times');
  });

  it('wrong: "Wrong — 3 lives left" (maxWrong 6, 3 wrong guesses so far)', () => {
    const state = roundState({ wrongGuesses: ['Q', 'Z', 'X'] });

    expect(buildGuessAnnouncement('wrong', 'X', state)).toBe('Wrong — 3 lives left');
  });

  it('wrong, singular: "Wrong — 1 life left" (maxWrong 6, 5 wrong guesses so far)', () => {
    const state = roundState({ wrongGuesses: ['Q', 'Z', 'X', 'B', 'C'] });

    expect(buildGuessAnnouncement('wrong', 'C', state)).toBe('Wrong — 1 life left');
  });

  it('duplicate: "Already guessed A"', () => {
    const state = roundState({ guessed: ['A'] });

    expect(buildGuessAnnouncement('duplicate', 'A', state)).toBe('Already guessed A');
  });

  it('ignored: no announcement (empty string) — not a real player-facing outcome', () => {
    const state = roundState({});

    expect(buildGuessAnnouncement('ignored', '1', state)).toBe('');
  });
});

describe('buildResultAnnouncement', () => {
  it('won: "You won! The word was STAR WARS"', () => {
    const state = roundState({ status: 'won' });

    expect(buildResultAnnouncement(state)).toBe('You won! The word was STAR WARS');
  });

  it('lost: "Out of lives. The word was STAR WARS"', () => {
    const state = roundState({ status: 'lost' });

    expect(buildResultAnnouncement(state)).toBe('Out of lives. The word was STAR WARS');
  });

  it('playing: no result announcement yet (empty string)', () => {
    const state = roundState({ status: 'playing' });

    expect(buildResultAnnouncement(state)).toBe('');
  });
});
