import { describe, expect, it, beforeEach } from '@jest/globals';
import { __resetPerfMarksForTest, getColdStartMs, markAppLaunch, markFirstInteractive } from '../src/lib/perf';

/**
 * `src/lib/perf.ts` unit tests (H5) — a mocked time source throughout (the
 * `now: () => number` param every mark function accepts), never a real
 * clock, so these assertions are exact and instant rather than
 * timing-sensitive. See that module's own doc comment for why this is a
 * hand-rolled `Date.now()`-based module rather than `react-native-performance`.
 */
describe('perf marks', () => {
  beforeEach(() => {
    __resetPerfMarksForTest();
  });

  it('getColdStartMs() is null before either mark has been recorded', () => {
    expect(getColdStartMs()).toBeNull();
  });

  it('getColdStartMs() is still null once only app_launch has been marked', () => {
    markAppLaunch(() => 1_000);

    expect(getColdStartMs()).toBeNull();
  });

  it('getColdStartMs() derives the millisecond delta once both marks have landed', () => {
    markAppLaunch(() => 1_000);
    markFirstInteractive(() => 1_450);

    expect(getColdStartMs()).toBe(450);
  });

  it('each mark is recorded exactly once — a later call never overwrites the first', () => {
    markAppLaunch(() => 1_000);
    markAppLaunch(() => 9_999);
    markFirstInteractive(() => 1_200);
    markFirstInteractive(() => 9_999);

    expect(getColdStartMs()).toBe(200);
  });

  it('defaults the time source to Date.now() when none is supplied', () => {
    const before = Date.now();
    markAppLaunch();
    markFirstInteractive();
    const after = Date.now();

    const coldStartMs = getColdStartMs();

    expect(coldStartMs).not.toBeNull();
    expect(coldStartMs as number).toBeGreaterThanOrEqual(0);
    expect(coldStartMs as number).toBeLessThanOrEqual(after - before);
  });

  it('__resetPerfMarksForTest() clears both marks back to their pre-launch state', () => {
    markAppLaunch(() => 1_000);
    markFirstInteractive(() => 1_100);
    expect(getColdStartMs()).toBe(100);

    __resetPerfMarksForTest();

    expect(getColdStartMs()).toBeNull();
  });
});
