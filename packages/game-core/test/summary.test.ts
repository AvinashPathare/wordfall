import { describe, it, expect } from 'vitest';
import { startRound, guessLetter } from '../src/round';
import { roundSummary } from '../src/summary';

describe('roundSummary', () => {
  it('won state → result "won" with correct wrongCount', () => {
    let s = startRound({ id: 'w', text: 'CAT' });
    s = guessLetter(s, 'X').state;               // one wrong guess
    for (const l of ['C', 'A', 'T']) s = guessLetter(s, l).state;
    expect(s.status).toBe('won');

    const summary = roundSummary(s, { startedAt: 1_000, endedAt: 5_000, hintUsed: false });
    expect(summary.result).toBe('won');
    expect(summary.wrongCount).toBe(1);
  });

  it('lost state → "lost", wrongCount === 6', () => {
    let s = startRound({ id: 'w', text: 'CAT' });
    for (const l of ['B', 'D', 'E', 'F', 'G', 'H']) s = guessLetter(s, l).state;
    expect(s.status).toBe('lost');

    const summary = roundSummary(s, { startedAt: 0, endedAt: 100, hintUsed: false });
    expect(summary.result).toBe('lost');
    expect(summary.wrongCount).toBe(6);
  });

  it('playing state (mid-round) → "abandoned" (F-PLAY-08)', () => {
    let s = startRound({ id: 'w', text: 'BANANA' });
    s = guessLetter(s, 'A').state;
    expect(s.status).toBe('playing');

    const summary = roundSummary(s, { startedAt: 0, endedAt: 50, hintUsed: false });
    expect(summary.result).toBe('abandoned');
  });

  it('durationMs = endedAt - startedAt', () => {
    const s = startRound({ id: 'w', text: 'CAT' });
    const summary = roundSummary(s, { startedAt: 1_000, endedAt: 7_500, hintUsed: false });
    expect(summary.durationMs).toBe(6_500);
  });

  it('clock skew: negative delta clamps to 0', () => {
    const s = startRound({ id: 'w', text: 'CAT' });
    const summary = roundSummary(s, { startedAt: 5_000, endedAt: 1_000, hintUsed: false });
    expect(summary.durationMs).toBe(0);
  });

  it('hintUsed passthrough — true', () => {
    const s = startRound({ id: 'w', text: 'CAT' });
    const summary = roundSummary(s, { startedAt: 0, endedAt: 0, hintUsed: true });
    expect(summary.hintUsed).toBe(true);
  });

  it('hintUsed passthrough — false', () => {
    const s = startRound({ id: 'w', text: 'CAT' });
    const summary = roundSummary(s, { startedAt: 0, endedAt: 0, hintUsed: false });
    expect(summary.hintUsed).toBe(false);
  });
});
