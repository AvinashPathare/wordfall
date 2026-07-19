import type { GuessOutcome, RoundState } from '@wordfall/game-core';

/**
 * Per-guess announcement (§4 a11y — delivered via
 * `AccessibilityInfo.announceForAccessibility` on this platform, RN's
 * imperative equivalent of web's `aria-live="polite"` region — there is no
 * DOM live region to render here). Pure function of the guess outcome, the
 * guessed letter, and `state` — the `RoundState` *after* the guess was
 * applied — so "appears N times" / "N lives left" reflect the guess that
 * just landed. `'ignored'` covers inputs that never reach the player as a
 * real outcome (e.g. a non-letter key slipping through) and produces no
 * announcement.
 *
 * Byte-identical to apps/web/src/lib/announcements.ts's
 * `buildGuessAnnouncement` (H3b brief: "strings must be byte-identical") —
 * only the module boundary (a `.ts` file here vs there, both plain ESM)
 * differs; every literal string below is copied verbatim.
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
 * Round-end announcement (§4 a11y). Takes over the single announcement
 * channel once a guess ends the round, in place of that guess's own
 * per-guess announcement (see `app/play/[categoryId].tsx`'s wiring: it
 * routes to whichever of these two applies based on the post-guess
 * `state.status`, exactly mirroring apps/web's `Play.tsx`).
 *
 * Byte-identical to apps/web/src/lib/announcements.ts's
 * `buildResultAnnouncement`.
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
