import type { Analytics, AnalyticsEvent } from '@wordfall/analytics';
import {
  KeyValueRecentWordsStore,
  KeyValueStatsStore,
  MemoryKeyValue,
  SeedContentRepository,
  type ContentSnapshot,
  type RecentWordsStore,
  type StatsStore,
} from '@wordfall/content-client';

// Synthetic fixture data (no dictionary words, no seed category names/colors)
// so this package never needs to import @wordfall/content-schema or reuse
// real seed content — every id/name/color/hint below exists only for these
// tests.

/** Builds a minimal, internally-consistent ContentSnapshot for tests. */
export function buildSnapshot(overrides?: Partial<ContentSnapshot>): ContentSnapshot {
  return {
    schemaVersion: '1.0',
    contentVersion: 7,
    publishedAt: '2026-07-01T00:00:00Z',
    config: { maxWrong: 6 },
    categories: [
      { id: 'cat-alpha', name: 'Alpha Set', emoji: '🔺', color: '#113355', order: 1, enabled: true, locale: 'en' },
      { id: 'cat-beta', name: 'Beta Set', emoji: '🔻', color: '#553311', order: 2, enabled: true, locale: 'en' },
    ],
    words: [
      { id: 'w-alpha-1', categoryId: 'cat-alpha', text: 'ALPHA ONE', hint: 'clue-alpha-1', difficulty: 'easy', enabled: true },
      { id: 'w-alpha-2', categoryId: 'cat-alpha', text: 'ALPHA TWO', hint: 'clue-alpha-2', difficulty: 'medium', enabled: true },
      { id: 'w-alpha-3', categoryId: 'cat-alpha', text: 'ALPHA THREE', hint: 'clue-alpha-3', difficulty: 'hard', enabled: true },
      { id: 'w-alpha-4', categoryId: 'cat-alpha', text: 'ALPHA FOUR', hint: 'clue-alpha-4', difficulty: 'easy', enabled: true },
      { id: 'w-alpha-5', categoryId: 'cat-alpha', text: 'ALPHA FIVE', hint: 'clue-alpha-5', difficulty: 'easy', enabled: true },
      { id: 'w-alpha-6', categoryId: 'cat-alpha', text: 'ALPHA SIX', hint: 'clue-alpha-6', difficulty: 'easy', enabled: true },
      { id: 'w-alpha-7', categoryId: 'cat-alpha', text: 'ALPHA SEVEN', hint: 'clue-alpha-7', difficulty: 'easy', enabled: true },
      { id: 'w-beta-1', categoryId: 'cat-beta', text: 'BETA ONE', hint: 'clue-beta-1', difficulty: 'easy', enabled: true },
      { id: 'w-beta-2', categoryId: 'cat-beta', text: 'BETA TWO', hint: 'clue-beta-2', difficulty: 'medium', enabled: true },
    ],
    ...overrides,
  };
}

/** A category that is `enabled` in the snapshot but has zero enabled words — F-CAT-04. */
export function emptyWordsCategory(id = 'cat-empty', order = 3): ContentSnapshot['categories'][number] {
  return { id, name: 'Empty Set', emoji: '⬜', color: '#334455', order, enabled: true, locale: 'en' };
}

export function buildRepo(snapshot: ContentSnapshot = buildSnapshot()): SeedContentRepository {
  return new SeedContentRepository(snapshot);
}

export function buildRecentStore(): RecentWordsStore {
  return new KeyValueRecentWordsStore(new MemoryKeyValue());
}

export function buildStatsStore(): StatsStore {
  return new KeyValueStatsStore(new MemoryKeyValue());
}

/** Real in-memory Analytics fake (records every tracked event; not a mock). */
export class FakeAnalytics implements Analytics {
  readonly events: AnalyticsEvent[] = [];

  track(event: AnalyticsEvent): void {
    this.events.push(event);
  }

  reset(): void {
    this.events.length = 0;
  }
}
