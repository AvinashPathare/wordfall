import { guessLetter } from '@wordfall/game-core';
import type { RoundState } from '@wordfall/game-core';

const LETTER_RE = /[A-Z]/;

/**
 * E7 (F-CMS-06 — "editors see any word exactly as the game masks it"): the
 * in-CMS word preview's reveal-next-letter step order. Distinct letters of
 * `answer`, in first-appearance reading order (spaces and punctuation
 * excluded, mirroring `Cell`'s own `'letter'` vs `'punct'` split in
 * `@wordfall/game-core`) — the same order `WordBoard`'s board-reading-order
 * cascade animates in, since each step here is one more `guessLetter` call
 * (see `revealNextLetter` below), not a direct cell mutation.
 *
 * `answer` is expected already normalized (uppercase — `startRound`'s own
 * output), but this uppercases defensively so a raw, not-yet-started word's
 * `text` works too.
 */
export function revealSequence(answer: string): string[] {
  const seen = new Set<string>();
  const sequence: string[] = [];
  for (const ch of answer.toUpperCase()) {
    if (LETTER_RE.test(ch) && !seen.has(ch)) {
      seen.add(ch);
      sequence.push(ch);
    }
  }
  return sequence;
}

/**
 * Advances a preview round by one simulated correct guess — the next letter
 * in `revealSequence(round.answer)` that hasn't been guessed yet. Every
 * letter in that sequence is drawn from the answer itself, so this can never
 * produce a wrong guess or exhaust `maxWrong`; the round can only ever end by
 * reaching `won` (via `guessLetter`'s own win check once the last distinct
 * letter lands), exactly the same masking transition a real playthrough's
 * final correct guess produces.
 *
 * A no-op (returns `round` unchanged, same reference) once the round has
 * already ended (`status !== 'playing'`) or every distinct letter is already
 * revealed — the preview's "Reveal next letter" control disables itself off
 * of this same condition (see `word-preview-board.tsx`), but this guard is
 * what actually makes a stray extra call safe regardless.
 */
export function revealNextLetter(round: RoundState): RoundState {
  if (round.status !== 'playing') {
    return round;
  }

  const nextLetter = revealSequence(round.answer).find((letter) => !round.guessed.includes(letter));
  if (!nextLetter) {
    return round;
  }

  return guessLetter(round, nextLetter).state;
}
