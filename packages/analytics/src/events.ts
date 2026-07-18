/**
 * Frozen analytics event contract (§3.4) — the exact PRD event table, byte
 * for byte. This package defines only the shape every event/tracker must
 * conform to; transport, the offline queue, and install-ID lifecycle are
 * Workstream I1's job, not this one's.
 */
export type AnalyticsEvent =
  | { name: 'app_open'; platform: 'ios' | 'android' | 'web'; contentVersion: number; coldStartMs: number }
  | { name: 'content_sync'; result: '200' | '304' | 'fail'; latencyMs: number; fromVersion: number; toVersion: number }
  | { name: 'category_open'; categoryId: string }
  | { name: 'round_start'; categoryId: string; wordId: string; difficulty: 'easy' | 'medium' | 'hard' }
  | { name: 'round_end'; result: 'won' | 'lost' | 'abandoned'; wrongCount: number; durationMs: number; hintUsed: boolean }
  | { name: 'hint_used'; categoryId: string; wordId: string; revealedAtWrongCount: number }
  | { name: 'content_integrity'; issue: 'emptyCategory' | 'schemaReject'; contentVersion: number }
  | { name: 'error'; domain: string; code: string }; // never stack PII

/** Tracking surface every client depends on (§3.4). */
export interface Analytics {
  track(e: AnalyticsEvent): void;
  /** New install ID — e.g. after a user resets/reinstalls. */
  reset(): void;
}
