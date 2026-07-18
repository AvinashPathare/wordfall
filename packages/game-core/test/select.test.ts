import { describe, it, expect } from 'vitest';
import { pickWord } from '../src/select';

const words = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, text: 'WORD', enabled: true }));

describe('pickWord', () => {
  it('never returns a disabled word', () => {
    const pool = [...words(3), { id: 'off', text: 'WORD', enabled: false }];
    for (let i = 0; i < 50; i++) expect(pickWord(pool, [], () => i / 50).id).not.toBe('off');
  });

  it('excludes the last 5 played', () => {
    const recent = ['w0', 'w1', 'w2', 'w3', 'w4'];
    for (let i = 0; i < 50; i++) expect(recent).not.toContain(pickWord(words(10), recent, () => i / 50).id);
  });

  it('small packs never starve: with n enabled words, excludes only last min(5, n-1)', () => {
    // words(3) with 5 recents: window = min(5, 3-1) = 2 most recent = ['w3', 'w4'],
    // neither of which is in the pool, so all 3 words remain eligible — must not throw.
    expect(() => pickWord(words(3), ['w0', 'w1', 'w2', 'w3', 'w4'], () => 0)).not.toThrow();
  });

  it('exclusion window takes the most RECENT entries, not the first ones', () => {
    // words(3) = w0, w1, w2. recentIds = ['w9', 'w0', 'w1'] (w9 not in pool).
    // window = min(5, 3-1) = 2 most recent entries = ['w0', 'w1'] → only 'w2' is eligible.
    const pool = words(3);
    const recent = ['w9', 'w0', 'w1'];
    for (let i = 0; i < 50; i++) expect(pickWord(pool, recent, () => i / 50).id).toBe('w2');
  });

  it('is uniform over the eligible pool (chi-squared-ish sanity)', () => {
    let s = 42;
    const rand = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const recent = ['w0', 'w1', 'w2', 'w3', 'w4'];
    const tally: Record<string, number> = {};
    for (let i = 0; i < 10000; i++) {
      const id = pickWord(words(10), recent, rand).id;
      tally[id] = (tally[id] ?? 0) + 1;
    }
    for (let i = 0; i < 5; i++) expect(tally[`w${i}`] ?? 0).toBe(0);
    for (let i = 5; i < 10; i++) {
      const count = tally[`w${i}`] ?? 0;
      expect(count).toBeGreaterThanOrEqual(1800);
      expect(count).toBeLessThanOrEqual(2200);
    }
  });

  it('throws on zero enabled words — callers must pre-filter (F-CAT-04 hides those categories)', () => {
    expect(() => pickWord([], [], () => 0)).toThrow();
  });
});
