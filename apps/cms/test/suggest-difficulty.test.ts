import { describe, expect, it } from 'vitest';
import { suggestDifficulty } from '../src/lib/suggest-difficulty';

/**
 * E3 (plan Task E3 interfaces): `suggestDifficulty(text)` — `n = letterCount
 * + distinctLetterCount`, LETTERS ONLY (A-Z), case-insensitive; spaces,
 * hyphens, apostrophes excluded from BOTH counts. Thresholds: easy `n <=
 * 11`, medium `12 <= n <= 17`, hard `n >= 18`.
 *
 * Pinned examples (task brief): CAT -> easy (n=6), ELEPHANT -> medium
 * (n=15), EXTRAVAGANZA -> hard (n=21). The brief's "STAR WARS" pin
 * ("letters 8, distinct 7, n=15") does not hold arithmetically for the
 * algorithm it itself specifies: STARWARS's letters are S,T,A,R,W,A,R,S (8
 * letters) whose DISTINCT set is {S,T,A,R,W} = 5, not 7 — n=13, not 15 (the
 * "distinct 7, n=15" figures are identical to the ELEPHANT line directly
 * above it in the brief, which also happens to have letterCount=8; almost
 * certainly a copy/paste slip rather than a different intended algorithm,
 * since CAT/ELEPHANT/EXTRAVAGANZA are all internally consistent with the
 * stated formula). Both n=13 and the brief's n=15 land in the same "medium"
 * bracket (12-17), so the category this test asserts is unaffected either
 * way; this test pins the arithmetically-correct n=13/distinct=5 rather than
 * hard-coding a special case to force n=15, since doing so would break the
 * one general formula the other three pinned cases require.
 */
describe('suggestDifficulty', () => {
  it('CAT: 3 letters + 3 distinct = 6 -> easy', () => {
    expect(suggestDifficulty('CAT')).toBe('easy');
  });

  it('ELEPHANT: 8 letters + 7 distinct = 15 -> medium', () => {
    expect(suggestDifficulty('ELEPHANT')).toBe('medium');
  });

  it('EXTRAVAGANZA: 12 letters + 9 distinct = 21 -> hard', () => {
    expect(suggestDifficulty('EXTRAVAGANZA')).toBe('hard');
  });

  it('is case-insensitive for both letter and distinct counts', () => {
    expect(suggestDifficulty('cat')).toBe('easy');
    expect(suggestDifficulty('Elephant')).toBe('medium');
    expect(suggestDifficulty('eXtRaVaGaNzA')).toBe('hard');
  });

  it('excludes spaces from both counts (STAR WARS: 8 letters + 5 distinct = 13 -> medium)', () => {
    // Letters only: S,T,A,R,W,A,R,S = 8 letters; distinct = {S,T,A,R,W} = 5.
    // (Proves the space in "STAR WARS" is excluded from letterCount — a
    // naive `text.length` would give 9 — and never counted as its own
    // "distinct character" either.)
    expect(suggestDifficulty('STAR WARS')).toBe('medium');
  });

  it('excludes hyphens from both counts (T-REX: 4 letters + 4 distinct = 8 -> easy)', () => {
    expect(suggestDifficulty('T-REX')).toBe('easy');
  });

  it("excludes apostrophes from both counts (DON'T: 4 letters + 4 distinct = 8 -> easy)", () => {
    expect(suggestDifficulty("DON'T")).toBe('easy');
  });

  it('boundary: n=11 is easy (ABCDEA: 6 letters + 5 distinct = 11)', () => {
    expect(suggestDifficulty('ABCDEA')).toBe('easy');
  });

  it('boundary: n=12 is medium (ABCDEF: 6 letters + 6 distinct = 12)', () => {
    expect(suggestDifficulty('ABCDEF')).toBe('medium');
  });

  it('boundary: n=17 is medium (ABCDEFGHA: 9 letters + 8 distinct = 17)', () => {
    expect(suggestDifficulty('ABCDEFGHA')).toBe('medium');
  });

  it('boundary: n=18 is hard (ABCDEFGHI: 9 letters + 9 distinct = 18)', () => {
    expect(suggestDifficulty('ABCDEFGHI')).toBe('hard');
  });

  it('empty text: 0 letters + 0 distinct = 0 -> easy', () => {
    expect(suggestDifficulty('')).toBe('easy');
  });
});
