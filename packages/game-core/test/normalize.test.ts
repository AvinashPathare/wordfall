import { describe, it, expect } from 'vitest';
import { normalizeWord, InvalidWordError } from '../src/normalize';

describe('normalizeWord', () => {
  it('uppercases and trims', () => expect(normalizeWord('  star wars ')).toBe('STAR WARS'));
  it('collapses internal whitespace', () => expect(normalizeWord('star   wars')).toBe('STAR WARS'));
  it('keeps hyphen and apostrophe', () => {
    expect(normalizeWord('Spider-Man')).toBe('SPIDER-MAN');
    expect(normalizeWord("don't")).toBe("DON'T");
  });
  it('rejects accents (v1.0 charset)', () => expect(() => normalizeWord('CAFÉ')).toThrow(InvalidWordError));
  it('rejects digits and symbols', () => expect(() => normalizeWord('R2D2')).toThrow(InvalidWordError));
  it('rejects length <2 and >24', () => {
    expect(() => normalizeWord('A')).toThrow(InvalidWordError);
    expect(() => normalizeWord('A'.repeat(25))).toThrow(InvalidWordError);
  });
});
