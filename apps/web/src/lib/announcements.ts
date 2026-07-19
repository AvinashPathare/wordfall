import type { GuessOutcome, RoundState } from '@wordfall/game-core';

/**
 * Per-guess aria-live announcement (§4 a11y — guesses announced via
 * `aria-live="polite"`). Pure function of the guess outcome, the guessed
 * letter, and `state` — the `RoundState` *after* the guess was applied — so
 * "appears N times" / "N lives left" reflect the guess that just landed.
 * `'ignored'` covers inputs that never reach the player as a real outcome
 * (e.g. a non-letter key slipping through) and produces no announcement.
 */
export function buildGuessAnnouncement(outcome: GuessOutcome, letter: string, state: RoundState): string {
  switch (outcome) {
    case 'correct': {
      const count = state.words.flat().filter((cell) => cell.kind === 'letter' && cell.char === letter).length;
      return `Correct — ${letter} appears ${count} time${count === 1 ? '' : 's'}`;
    }
    case 'wrong': {
      const livesLeft = state.maxWrong - state.wrongGuesses.length;
      return `Wrong — ${livesLeft} ${livesLeft === 1 ? 'life' : 'lives'} left`;
    }
    case 'duplicate':
      return `Already guessed ${letter}`;
    case 'ignored':
      return '';
  }
}

/**
 * Round-end announcement (§4 a11y — results announced via
 * `aria-live="polite"`). Takes over the single aria-live region once a guess
 * ends the round, in place of that guess's own per-guess announcement.
 */
export function buildResultAnnouncement(state: RoundState): string {
  switch (state.status) {
    case 'won':
      return `You won! The word was ${state.answer}`;
    case 'lost':
      return `Out of lives. The word was ${state.answer}`;
    case 'playing':
      return '';
  }
}
