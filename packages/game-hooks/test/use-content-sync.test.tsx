import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  ApiContentRepository,
  MemorySnapshotStore,
  type ContentRepository,
  type FetchResponseLike,
  type SyncResult,
} from '@wordfall/content-client';
import { useContentSync } from '../src/use-content-sync';
import { FakeAnalytics, buildRepo, buildSnapshot } from './fixtures';

afterEach(() => {
  vi.useRealTimers();
});

async function flush(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe('useContentSync', () => {
  it('F-SYNC-01: syncs once on mount', async () => {
    const repo = buildRepo();
    const syncSpy = vi.spyOn(repo, 'sync');
    const analytics = new FakeAnalytics();

    renderHook(() => useContentSync(repo, analytics));

    await waitFor(() => expect(syncSpy).toHaveBeenCalledTimes(1));
  });

  it('maps an "updated" SyncResult to content_sync {result: "200", fromVersion, toVersion}', async () => {
    const seed = buildSnapshot({ contentVersion: 1 });
    const store = new MemorySnapshotStore();
    const nextSnapshot = buildSnapshot({ contentVersion: 2 });
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => '"etag-v2"' },
      text: async () => JSON.stringify(nextSnapshot),
    } satisfies FetchResponseLike);
    const repo = new ApiContentRepository('https://content.example.com', fetchFn, store, seed);
    const analytics = new FakeAnalytics();

    renderHook(() => useContentSync(repo, analytics));

    await waitFor(() => expect(analytics.events).toHaveLength(1));
    expect(analytics.events[0]).toEqual({
      name: 'content_sync',
      result: '200',
      latencyMs: expect.any(Number),
      fromVersion: 1,
      toVersion: 2,
    });
  });

  it('maps a "not-modified" SyncResult to content_sync {result: "304"} using the current contentVersion for both from/to', async () => {
    const seed = buildSnapshot({ contentVersion: 5 });
    const store = new MemorySnapshotStore();
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      status: 304,
      headers: { get: () => null },
      text: async () => {
        throw new Error('unexpected text() call on a 304');
      },
    } satisfies FetchResponseLike);
    const repo = new ApiContentRepository('https://content.example.com', fetchFn, store, seed);
    const analytics = new FakeAnalytics();

    renderHook(() => useContentSync(repo, analytics));

    await waitFor(() => expect(analytics.events).toHaveLength(1));
    expect(analytics.events[0]).toEqual({
      name: 'content_sync',
      result: '304',
      latencyMs: expect.any(Number),
      fromVersion: 5,
      toVersion: 5,
    });
  });

  it('maps a "failed" SyncResult to content_sync {result: "fail"} using the current contentVersion for both from/to', async () => {
    const seed = buildSnapshot({ contentVersion: 9 });
    const store = new MemorySnapshotStore();
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('offline'));
    const repo = new ApiContentRepository('https://content.example.com', fetchFn, store, seed);
    const analytics = new FakeAnalytics();

    renderHook(() => useContentSync(repo, analytics));

    await waitFor(() => expect(analytics.events).toHaveLength(1));
    expect(analytics.events[0]).toEqual({
      name: 'content_sync',
      result: 'fail',
      latencyMs: expect.any(Number),
      fromVersion: 9,
      toVersion: 9,
    });
  });

  it('never surfaces errors: a repo whose sync() rejects does not throw or crash the hook', async () => {
    const analytics = new FakeAnalytics();
    const throwingRepo: ContentRepository = {
      async getSnapshot() {
        return buildSnapshot();
      },
      async getCategories() {
        return [];
      },
      async getWords() {
        return [];
      },
      async sync(): Promise<SyncResult> {
        throw new Error('contract-violating rejection, simulated defensively');
      },
    };

    expect(() => renderHook(() => useContentSync(throwingRepo, analytics))).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(analytics.events).toEqual([]);
  });

  it('re-syncs on a "visible" foreground event only after >=15 minutes since the last sync', async () => {
    vi.useFakeTimers();
    const repo = buildRepo();
    const syncSpy = vi.spyOn(repo, 'sync');
    const analytics = new FakeAnalytics();

    renderHook(() => useContentSync(repo, analytics));
    await flush();
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Foreground event well within the 15-minute window: no resync.
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Foreground event past the 15-minute window: resync.
    await vi.advanceTimersByTimeAsync(11 * 60 * 1000); // total 16 min since the mount sync
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(syncSpy).toHaveBeenCalledTimes(2);
  });

  it('cleans up the visibilitychange listener on unmount', async () => {
    const repo = buildRepo();
    const analytics = new FakeAnalytics();
    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');

    const { unmount } = renderHook(() => useContentSync(repo, analytics));
    await waitFor(() => expect(addSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function)));

    const [, handler] = addSpy.mock.calls.find(([eventName]) => eventName === 'visibilitychange')!;
    unmount();

    expect(removeSpy).toHaveBeenCalledWith('visibilitychange', handler);
  });
});
