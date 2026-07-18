import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  ApiContentRepository,
  MemorySnapshotStore,
  type ContentSnapshot,
  type FetchResponseLike,
} from '@wordfall/content-client';
import { useGameRound } from '../src/use-game-round';
import { FakeAnalytics, buildRecentStore, buildRepo, buildSnapshot, buildStatsStore } from './fixtures';

function soloSnapshot(overrides?: Partial<ContentSnapshot>): ContentSnapshot {
  return buildSnapshot({
    categories: [{ id: 'solo', name: 'Solo Set', emoji: '⭐', color: '#224466', order: 1, enabled: true, locale: 'en' }],
    words: [{ id: 'solo-1', categoryId: 'solo', text: 'CAT', hint: 'clue-solo-1', difficulty: 'medium', enabled: true }],
    ...overrides,
  });
}

function duoSnapshot(overrides?: Partial<ContentSnapshot>): ContentSnapshot {
  return buildSnapshot({
    categories: [{ id: 'duo', name: 'Duo Set', emoji: '⭐', color: '#665544', order: 1, enabled: true, locale: 'en' }],
    words: [
      { id: 'duo-a', categoryId: 'duo', text: 'DOG', hint: 'clue-duo-a', difficulty: 'easy', enabled: true },
      { id: 'duo-b', categoryId: 'duo', text: 'FOX', hint: 'clue-duo-b', difficulty: 'hard', enabled: true },
    ],
    ...overrides,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useGameRound', () => {
  it('picks via pickWord honoring the recent-words store, and pushes the picked word after picking', async () => {
    const repo = buildRepo(soloSnapshot());
    const recent = buildRecentStore();
    const stats = buildStatsStore();
    const analytics = new FakeAnalytics();

    const { result } = renderHook(() => useGameRound({ repo, recent, stats, analytics }, 'solo'));

    await waitFor(() => expect(result.current.round).not.toBeNull());

    expect(result.current.round?.wordId).toBe('solo-1');
    expect(result.current.round?.answer).toBe('CAT');
    await waitFor(async () => expect(await recent.get('solo')).toEqual(['solo-1']));
  });

  it('exposes the word hint text and emits round_start with the difficulty on pick', async () => {
    const repo = buildRepo(soloSnapshot());
    const recent = buildRecentStore();
    const stats = buildStatsStore();
    const analytics = new FakeAnalytics();

    const { result } = renderHook(() => useGameRound({ repo, recent, stats, analytics }, 'solo'));

    await waitFor(() => expect(result.current.round).not.toBeNull());

    expect(result.current.hint).toBe('clue-solo-1');
    expect(result.current.hintUsed).toBe(false);
    expect(analytics.events).toEqual([
      { name: 'round_start', categoryId: 'solo', wordId: 'solo-1', difficulty: 'medium' },
    ]);
  });

  it('respects an injected rand for word selection', async () => {
    const repo = buildRepo(duoSnapshot());
    const recent = buildRecentStore();
    const stats = buildStatsStore();
    const analytics = new FakeAnalytics();

    const { result } = renderHook(() =>
      useGameRound({ repo, recent, stats, analytics, rand: () => 0.99 }, 'duo')
    );

    await waitFor(() => expect(result.current.round).not.toBeNull());
    expect(result.current.round?.wordId).toBe('duo-b');
  });

  it('guess(letter) drives game-core: correct reveals, wrong reduces livesLeft', async () => {
    const repo = buildRepo(soloSnapshot());
    const recent = buildRecentStore();
    const stats = buildStatsStore();
    const analytics = new FakeAnalytics();

    const { result } = renderHook(() => useGameRound({ repo, recent, stats, analytics }, 'solo'));
    await waitFor(() => expect(result.current.round).not.toBeNull());

    const initialLives = result.current.livesLeft;

    act(() => result.current.guess('c'));
    expect(result.current.round?.guessed).toContain('C');

    act(() => result.current.guess('x'));
    expect(result.current.livesLeft).toBe(initialLives - 1);
  });

  it('records stats and emits round_end exactly once on a win', async () => {
    const repo = buildRepo(soloSnapshot({ config: { maxWrong: 6 } }));
    const recent = buildRecentStore();
    const stats = buildStatsStore();
    const analytics = new FakeAnalytics();

    const { result } = renderHook(() => useGameRound({ repo, recent, stats, analytics }, 'solo'));
    await waitFor(() => expect(result.current.round).not.toBeNull());

    act(() => result.current.guess('c'));
    act(() => result.current.guess('a'));
    act(() => result.current.guess('t'));

    await waitFor(() => expect(result.current.round?.status).toBe('won'));
    await waitFor(async () => expect((await stats.get('solo')).played).toBe(1));

    expect(await stats.get('solo')).toEqual({ played: 1, won: 1, streak: 1, bestStreak: 1 });
    const roundEndEvents = analytics.events.filter((e) => e.name === 'round_end');
    expect(roundEndEvents).toEqual([
      { name: 'round_end', result: 'won', wrongCount: 0, durationMs: expect.any(Number), hintUsed: false },
    ]);

    // Further guesses on a finished round must not double-record.
    act(() => result.current.guess('z'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await stats.get('solo')).played).toBe(1);
    expect(analytics.events.filter((e) => e.name === 'round_end')).toHaveLength(1);
  });

  it('records stats and emits round_end on a loss', async () => {
    const repo = buildRepo(soloSnapshot({ config: { maxWrong: 2 } }));
    const recent = buildRecentStore();
    const stats = buildStatsStore();
    const analytics = new FakeAnalytics();

    const { result } = renderHook(() => useGameRound({ repo, recent, stats, analytics }, 'solo'));
    await waitFor(() => expect(result.current.round).not.toBeNull());

    act(() => result.current.guess('x'));
    act(() => result.current.guess('y'));

    await waitFor(() => expect(result.current.round?.status).toBe('lost'));
    await waitFor(async () => expect((await stats.get('solo')).played).toBe(1));
    expect(await stats.get('solo')).toEqual({ played: 1, won: 0, streak: 0, bestStreak: 0 });
    expect(analytics.events.filter((e) => e.name === 'round_end')).toEqual([
      { name: 'round_end', result: 'lost', wrongCount: 2, durationMs: expect.any(Number), hintUsed: false },
    ]);
  });

  it('useHint() reveals a letter, sets hintUsed, and emits hint_used with revealedAtWrongCount', async () => {
    const repo = buildRepo(soloSnapshot());
    const recent = buildRecentStore();
    const stats = buildStatsStore();
    const analytics = new FakeAnalytics();

    const { result } = renderHook(() =>
      useGameRound({ repo, recent, stats, analytics, rand: () => 0 }, 'solo')
    );
    await waitFor(() => expect(result.current.round).not.toBeNull());

    act(() => result.current.guess('x')); // one wrong guess before hinting
    act(() => result.current.useHint());

    expect(result.current.hintUsed).toBe(true);
    expect(result.current.round?.guessed.length).toBeGreaterThan(1);
    expect(analytics.events).toContainEqual({
      name: 'hint_used',
      categoryId: 'solo',
      wordId: 'solo-1',
      revealedAtWrongCount: 1,
    });
  });

  it('playAgain() re-picks a new word in the same category (F-END-01)', async () => {
    const repo = buildRepo(duoSnapshot({ config: { maxWrong: 6 } }));
    const recent = buildRecentStore();
    const stats = buildStatsStore();
    const analytics = new FakeAnalytics();

    const { result } = renderHook(() =>
      useGameRound({ repo, recent, stats, analytics, rand: () => 0 }, 'duo')
    );
    await waitFor(() => expect(result.current.round).not.toBeNull());
    const firstWordId = result.current.round?.wordId;
    expect(firstWordId).toBe('duo-a');

    act(() => result.current.playAgain());
    await waitFor(() => expect(result.current.round?.wordId).not.toBe(firstWordId));

    expect(result.current.round?.wordId).toBe('duo-b');
    expect(result.current.hintUsed).toBe(false);
    expect(analytics.events.filter((e) => e.name === 'round_start')).toHaveLength(2);
  });

  it('abandon() fires round_end "abandoned" only when a round is active and unfinished', async () => {
    const repo = buildRepo(soloSnapshot());
    const recent = buildRecentStore();
    const stats = buildStatsStore();
    const analytics = new FakeAnalytics();

    const { result } = renderHook(() => useGameRound({ repo, recent, stats, analytics }, 'solo'));
    await waitFor(() => expect(result.current.round).not.toBeNull());

    act(() => result.current.abandon());

    expect(result.current.round).toBeNull();
    expect(analytics.events.filter((e) => e.name === 'round_end')).toEqual([
      { name: 'round_end', result: 'abandoned', wrongCount: 0, durationMs: expect.any(Number), hintUsed: false },
    ]);
    expect(await stats.get('solo')).toEqual({ played: 0, won: 0, streak: 0, bestStreak: 0 });

    // Calling abandon() again with no active round must not fire a second event.
    act(() => result.current.abandon());
    expect(analytics.events.filter((e) => e.name === 'round_end')).toHaveLength(1);
  });

  it('durationMs reflects elapsed time via Date.now (fake-timer friendly)', async () => {
    const repo = buildRepo(soloSnapshot());
    const recent = buildRecentStore();
    const stats = buildStatsStore();
    const analytics = new FakeAnalytics();

    const { result } = renderHook(() => useGameRound({ repo, recent, stats, analytics }, 'solo'));
    await waitFor(() => expect(result.current.round).not.toBeNull());

    vi.useFakeTimers();
    await vi.advanceTimersByTimeAsync(3000);

    act(() => result.current.abandon());

    const [roundEnd] = analytics.events.filter((e) => e.name === 'round_end');
    expect(roundEnd?.durationMs).toBeGreaterThanOrEqual(3000);
  });

  it('F-SYNC-05: a sync completing mid-round does not change exposed state; playAgain then uses the synced content', async () => {
    vi.useFakeTimers();

    const seed = soloSnapshot({ contentVersion: 1 });
    const store = new MemorySnapshotStore();
    let resolveFetch!: (response: FetchResponseLike) => void;
    const fetchFn = vi.fn().mockReturnValue(
      new Promise<FetchResponseLike>((resolve) => {
        resolveFetch = resolve;
      })
    );
    const repo = new ApiContentRepository('https://content.example.com', fetchFn, store, seed);
    const recent = buildRecentStore();
    const stats = buildStatsStore();
    const analytics = new FakeAnalytics();

    const { result } = renderHook(() => useGameRound({ repo, recent, stats, analytics }, 'solo'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.round?.wordId).toBe('solo-1');

    const roundBeforeSync = result.current.round;
    const hintBeforeSync = result.current.hint;
    const livesBeforeSync = result.current.livesLeft;

    // Kick off a sync mid-round; let it resolve to a new snapshot (different word, same category).
    const updatedSnapshot = soloSnapshot({
      contentVersion: 2,
      words: [{ id: 'solo-2', categoryId: 'solo', text: 'DOG', hint: 'clue-solo-2', difficulty: 'easy', enabled: true }],
    });
    const syncPromise = repo.sync();
    resolveFetch({
      ok: true,
      status: 200,
      headers: { get: () => '"etag-v2"' },
      text: async () => JSON.stringify(updatedSnapshot),
    });
    await act(async () => {
      await syncPromise;
    });

    // The hook's exposed state must be completely unaffected by the sync.
    expect(result.current.round).toEqual(roundBeforeSync);
    expect(result.current.hint).toBe(hintBeforeSync);
    expect(result.current.livesLeft).toBe(livesBeforeSync);

    // Finish the round, then playAgain() should read the now-synced content.
    act(() => result.current.guess('c'));
    act(() => result.current.guess('a'));
    act(() => result.current.guess('t'));
    expect(result.current.round?.status).toBe('won');

    act(() => result.current.playAgain());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.round?.wordId).toBe('solo-2');
    expect(result.current.round?.answer).toBe('DOG');
  });
});
