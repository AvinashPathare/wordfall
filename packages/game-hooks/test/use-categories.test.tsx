import { describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { Category, ContentRepository, SyncResult } from '@wordfall/content-client';
import { useCategories } from '../src/use-categories';
import { FakeAnalytics, buildRepo, buildSnapshot, emptyWordsCategory } from './fixtures';

describe('useCategories', () => {
  it('starts loading and transitions to ready with sorted, enabled-only categories', async () => {
    const snapshot = buildSnapshot();
    const repo = buildRepo(snapshot);
    const { result } = renderHook(() => useCategories(repo));

    expect(result.current.state).toBe('loading');
    expect(result.current.categories).toEqual([]);

    await waitFor(() => expect(result.current.state).toBe('ready'));

    expect(result.current.categories.map((c) => c.id)).toEqual(['cat-alpha', 'cat-beta']);
  });

  it('empty state when zero categories remain after filtering', async () => {
    const snapshot = buildSnapshot({ categories: [], words: [] });
    const repo = buildRepo(snapshot);
    const { result } = renderHook(() => useCategories(repo));

    await waitFor(() => expect(result.current.state).toBe('empty'));
    expect(result.current.categories).toEqual([]);
  });

  it('error state when the read rejects, and retry() re-invokes sync() then re-reads (F-CAT-03)', async () => {
    const snapshot = buildSnapshot();
    let getCategoriesCalls = 0;
    let syncCalls = 0;
    const repo: ContentRepository = {
      async getSnapshot() {
        return snapshot;
      },
      async getCategories(): Promise<Category[]> {
        getCategoriesCalls++;
        if (getCategoriesCalls === 1) {
          throw new Error('simulated read failure');
        }
        return snapshot.categories;
      },
      async getWords() {
        return [];
      },
      async sync(): Promise<SyncResult> {
        syncCalls++;
        return { result: 'not-modified', latencyMs: 1 };
      },
    };

    const { result } = renderHook(() => useCategories(repo));

    await waitFor(() => expect(result.current.state).toBe('error'));
    expect(result.current.categories).toEqual([]);

    result.current.retry();

    await waitFor(() => expect(result.current.state).toBe('ready'));
    expect(syncCalls).toBe(1);
    expect(getCategoriesCalls).toBe(2);
    expect(result.current.categories.map((c) => c.id)).toEqual(['cat-alpha', 'cat-beta']);
  });

  it('F-CAT-04: a zero-enabled-word category is filtered and tracked as content_integrity', async () => {
    const snapshot = buildSnapshot();
    snapshot.categories.push(emptyWordsCategory());
    const repo = buildRepo(snapshot);
    const analytics = new FakeAnalytics();

    const { result } = renderHook(() => useCategories(repo, analytics));

    await waitFor(() => expect(result.current.state).toBe('ready'));

    expect(result.current.categories.some((c) => c.id === 'cat-empty')).toBe(false);
    expect(analytics.events).toEqual([
      { name: 'content_integrity', issue: 'emptyCategory', contentVersion: snapshot.contentVersion },
    ]);
  });

  it('unmounting mid-fetch produces no React act warnings (no setState after unmount)', async () => {
    const repo = buildRepo();
    const { unmount } = renderHook(() => useCategories(repo));
    unmount();
    // Flush the pending getSnapshot/getCategories microtasks; a violation
    // would surface as a console.error from React, not a thrown exception —
    // covered by the repo-wide "pristine console output" self-review check.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
