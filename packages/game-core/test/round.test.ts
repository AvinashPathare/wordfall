import { describe, it, expect } from 'vitest';
import { startRound } from '../src/round';

describe('startRound', () => {
  it('STAR WARS → two cell groups, letters hidden', () => {
    const r = startRound({ id: 'movies-007', text: 'STAR WARS' });
    expect(r.words).toHaveLength(2);
    expect(r.words[0]!.map(c => c.char).join('')).toBe('STAR');
    expect(r.words.flat().every(c => c.kind === 'letter' && !c.revealed)).toBe(true);
  });
  it('SPIDER-MAN → one group, hyphen pre-filled punct', () => {
    const r = startRound({ id: 'w', text: 'SPIDER-MAN' });
    expect(r.words).toHaveLength(1);
    const hyphen = r.words[0]![6]!;
    expect(hyphen).toEqual({ char: '-', kind: 'punct', revealed: true });
  });
  it("WALL-E and apostrophes pre-fill as punct", () => {
    const r = startRound({ id: 'w', text: "WALL-E" });
    expect(r.words[0]!.filter(c => c.kind === 'punct')).toHaveLength(1);
  });
  it('is case-insensitive on input', () => {
    expect(startRound({ id: 'w', text: 'wall-e' }).answer).toBe('WALL-E');
  });
  it('defaults maxWrong to 6, accepts payload override', () => {
    expect(startRound({ id: 'w', text: 'CAT' }).maxWrong).toBe(6);
    expect(startRound({ id: 'w', text: 'CAT' }, { maxWrong: 8 }).maxWrong).toBe(8);
  });
});
