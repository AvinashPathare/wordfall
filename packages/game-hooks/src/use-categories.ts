import { useCallback, useEffect, useRef, useState } from 'react';
import type { Analytics } from '@wordfall/analytics';
import type { Category, ContentRepository, ContentSnapshot } from '@wordfall/content-client';

export type CategoriesState = 'loading' | 'error' | 'empty' | 'ready';

export interface UseCategoriesResult {
  state: CategoriesState;
  categories: Category[];
  retry(): void;
}

/**
 * `analytics` is intentionally optional: the frozen brief signature is
 * `useCategories(repo: ContentRepository)`, but F-CAT-04 (tracking
 * `content_integrity` for categories filtered out for having zero enabled
 * words) requires somewhere to send that event. Appending an optional
 * second parameter keeps every call written against the frozen one-arg
 * signature working unchanged while still letting callers opt into F-CAT-04
 * tracking. See task-C6-report.md for the full rationale.
 */
export function useCategories(repo: ContentRepository, analytics?: Analytics): UseCategoriesResult {
  const [state, setState] = useState<CategoriesState>('loading');
  const [categories, setCategories] = useState<Category[]>([]);
  const unmountedRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const [snapshot, filtered] = await Promise.all([repo.getSnapshot(), repo.getCategories()]);
      trackFilteredCategories(analytics, snapshot, filtered);
      if (unmountedRef.current) {
        return;
      }
      setCategories(filtered);
      setState(filtered.length === 0 ? 'empty' : 'ready');
    } catch {
      if (unmountedRef.current) {
        return;
      }
      setCategories([]);
      setState('error');
    }
  }, [repo, analytics]);

  useEffect(() => {
    unmountedRef.current = false;
    void load();
    return () => {
      unmountedRef.current = true;
    };
  }, [load]);

  const retry = useCallback(() => {
    setState('loading');
    void (async () => {
      // F-CAT-03: retry re-syncs before re-reading, so a retry after a
      // content update also picks up whatever sync() just landed.
      await repo.sync();
      await load();
    })();
  }, [repo, load]);

  return { state, categories, retry };
}

/**
 * F-CAT-04: `repo.getCategories()` already filters out any enabled category
 * with zero enabled words — this reconstructs which categories that was by
 * diffing the snapshot's own enabled categories against the filtered
 * result, and tracks one `content_integrity` event per filtered-out
 * category.
 */
function trackFilteredCategories(
  analytics: Analytics | undefined,
  snapshot: ContentSnapshot,
  filtered: Category[]
): void {
  if (!analytics) {
    return;
  }

  const filteredIds = new Set(filtered.map((category) => category.id));
  for (const category of snapshot.categories) {
    if (category.enabled && !filteredIds.has(category.id)) {
      analytics.track({ name: 'content_integrity', issue: 'emptyCategory', contentVersion: snapshot.contentVersion });
    }
  }
}
