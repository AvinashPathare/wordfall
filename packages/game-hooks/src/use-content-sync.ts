import { useCallback, useEffect, useRef } from 'react';
import type { Analytics, AnalyticsEvent } from '@wordfall/analytics';
import type { ContentRepository, SyncResult } from '@wordfall/content-client';

/** Minimum time between foreground-triggered re-syncs (decision C6-4). */
const FOREGROUND_RESYNC_INTERVAL_MS = 15 * 60 * 1000;

/**
 * Drives content sync (§3.3) on app launch (F-SYNC-01) and again whenever
 * the app returns to the foreground, provided at least
 * `FOREGROUND_RESYNC_INTERVAL_MS` has elapsed since the last sync attempt
 * (F-SYNC-03: syncing must never block or interrupt play, so this is purely
 * a background refresh — see `useGameRound` for why an in-flight round is
 * never affected by a sync landing mid-round, F-SYNC-05).
 *
 * Foreground detection is feature-detected via `document`'s
 * `visibilitychange` event (jsdom-testable, and correct for the web app).
 * There is no `document` in a React Native runtime, so this hook simply
 * never subscribes there — Workstream H (mobile) is responsible for
 * triggering an equivalent re-sync itself (e.g. wrapping React Native's
 * `AppState`), which this package deliberately does not import.
 *
 * `repo.sync()` is documented to never reject (F-SYNC-03), but this hook
 * still never surfaces an error to its caller even if that contract were
 * ever violated — sync is a background concern, not something that should
 * ever crash a render.
 */
export function useContentSync(repo: ContentRepository, analytics: Analytics): void {
  const lastSyncAtRef = useRef<number | null>(null);

  const runSync = useCallback(async () => {
    lastSyncAtRef.current = Date.now();
    try {
      const result = await repo.sync();
      const snapshot = await repo.getSnapshot();
      analytics.track(toContentSyncEvent(result, snapshot.contentVersion));
    } catch {
      // Never surface a sync failure to the caller — see the doc comment above.
    }
  }, [repo, analytics]);

  // F-SYNC-01: one sync on launch/mount.
  useEffect(() => {
    void runSync();
  }, [runSync]);

  // Foreground re-sync, gated by the interval above.
  useEffect(() => {
    if (typeof document === 'undefined') {
      // No Page Visibility API outside a DOM environment (e.g. React Native).
      return;
    }

    const handleVisibilityChange = (): void => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      const lastSyncAt = lastSyncAtRef.current;
      if (lastSyncAt !== null && Date.now() - lastSyncAt < FOREGROUND_RESYNC_INTERVAL_MS) {
        return;
      }
      void runSync();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [runSync]);
}

/**
 * content_sync event mapping (decision C6-5): `updated` -> '200' with its
 * own from/toVersion; `not-modified` -> '304'; `failed` -> 'fail'; for the
 * latter two (nothing changed, or the sync attempt didn't produce a new
 * snapshot) both fromVersion and toVersion report the *current* snapshot's
 * contentVersion, since there is no other meaningful "from" to report.
 */
function toContentSyncEvent(result: SyncResult, currentContentVersion: number): AnalyticsEvent {
  if (result.result === 'updated') {
    return {
      name: 'content_sync',
      result: '200',
      latencyMs: result.latencyMs,
      fromVersion: result.fromVersion,
      toVersion: result.toVersion,
    };
  }

  if (result.result === 'not-modified') {
    return {
      name: 'content_sync',
      result: '304',
      latencyMs: result.latencyMs,
      fromVersion: currentContentVersion,
      toVersion: currentContentVersion,
    };
  }

  return {
    name: 'content_sync',
    result: 'fail',
    latencyMs: result.latencyMs,
    fromVersion: currentContentVersion,
    toVersion: currentContentVersion,
  };
}
