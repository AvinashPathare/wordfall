import type { Analytics, AnalyticsEvent } from '@wordfall/analytics';
import {
  KeyValueRecentWordsStore,
  KeyValueStatsStore,
  MemoryKeyValue,
  SeedContentRepository,
  type ContentSnapshot,
} from '@wordfall/content-client';
import { KeyValueSettingsStore, type Services } from '../src/lib/services';

// Synthetic fixture data (no dictionary words, no real seed category
// names/colors) — mirrors apps/web/test/fixtures.ts and
// packages/game-hooks/test/fixtures.ts, so this app's tests never need to
// reuse the real committed seed content, and never need to import
// @wordfall/content-schema directly (the §2 boundary this app's eslint
// config enforces).
function buildSnapshot(): ContentSnapshot {
  return {
    schemaVersion: '1.0',
    contentVersion: 1,
    publishedAt: '2026-07-01T00:00:00Z',
    config: { maxWrong: 6 },
    categories: [{ id: 'cat-alpha', name: 'Alpha Set', emoji: '🔺', color: '#113355', order: 1, enabled: true, locale: 'en' }],
    words: [
      { id: 'w-alpha-1', categoryId: 'cat-alpha', text: 'ALPHA', hint: 'clue-alpha', difficulty: 'easy', enabled: true },
    ],
  };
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

/** Builds a full `Services` bundle over real, in-memory implementations (no MMKV, no network) for rendering screens under a `<ServicesProvider>` in tests. */
export function buildStubServices(): Services {
  const keyValue = new MemoryKeyValue();
  return {
    repo: new SeedContentRepository(buildSnapshot()),
    recent: new KeyValueRecentWordsStore(keyValue),
    stats: new KeyValueStatsStore(keyValue),
    settings: new KeyValueSettingsStore(keyValue),
    analytics: new FakeAnalytics(),
  };
}
