export type Difficulty = 'easy' | 'medium' | 'hard';

const LETTER_RE = /[A-Za-z]/g;

/**
 * E3: difficulty auto-suggestion (plan Task E3 interfaces). `n = letterCount
 * + distinctLetterCount`, counting LETTERS ONLY (A-Z), case-insensitive —
 * spaces, hyphens, and apostrophes are excluded from BOTH counts. This runs
 * on whatever raw text the editor has typed so far (before/independent of
 * `wordSchema` validation), so it never throws regardless of charset.
 *
 * Thresholds: `easy` for `n <= 11`, `medium` for `12 <= n <= 17`, `hard` for
 * `n >= 18` (pinned examples: CAT n=6 easy, ELEPHANT n=15 medium,
 * EXTRAVAGANZA n=21 hard — see `test/suggest-difficulty.test.ts`).
 *
 * Applied by `src/server/actions/words.ts` ONLY when the editor leaves the
 * difficulty field on "auto" (an empty string, never a value this function
 * itself returns) — an explicit editor choice is always respected verbatim
 * and never routed through this function.
 */
export function suggestDifficulty(text: string): Difficulty {
  const letters = text.match(LETTER_RE) ?? [];
  const letterCount = letters.length;
  const distinctLetterCount = new Set(letters.map((letter) => letter.toUpperCase())).size;
  const n = letterCount + distinctLetterCount;

  if (n <= 11) return 'easy';
  if (n <= 17) return 'medium';
  return 'hard';
}
