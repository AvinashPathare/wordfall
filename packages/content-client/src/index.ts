export type { SnapshotStore } from './snapshot-store';
export { MemorySnapshotStore } from './snapshot-store';
export { IdbSnapshotStore } from './idb-snapshot-store';
export { MmkvSnapshotStore } from './mmkv-snapshot-store';
export type { MmkvLike } from './mmkv-snapshot-store';
export type { ContentRepository, SyncResult } from './types';
// Type-only re-export so packages whose §2 boundary forbids importing
// @wordfall/content-schema directly (e.g. @wordfall/game-hooks) can still
// name the payload types they consume from a ContentRepository.
export type { Category, Word, ContentSnapshot } from '@wordfall/content-schema';
// Value re-export: apps construct `ApiContentRepository(..., seed)` with a
// validated snapshot, but the §2 boundary forbids apps importing
// @wordfall/content-schema directly — this is the composition root's only
// way to validate the seed JSON it reads from the "./seed/seed.json"
// subpath export below.
export { parseSnapshot } from '@wordfall/content-schema';
export { SeedContentRepository } from './seed-repository';
export { ApiContentRepository } from './api-repository';
export type { FetchLike, FetchInitLike, FetchResponseLike } from './api-repository';
export type { KeyValue } from './key-value';
export { MemoryKeyValue } from './key-value';
export { IdbKeyValue } from './idb-key-value';
export { MmkvKeyValue } from './mmkv-key-value';
export type { RecentWordsStore } from './recent-words';
export { KeyValueRecentWordsStore } from './recent-words';
export type { CategoryStats, StatsStore } from './stats-store';
export { KeyValueStatsStore } from './stats-store';
export type { Settings, SettingsStore } from './settings-store';
export { KeyValueSettingsStore } from './settings-store';
