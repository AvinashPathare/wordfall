import { createContext, useContext, type ReactNode } from 'react';
import type { Analytics } from '@wordfall/analytics';
import type { ContentRepository, KeyValue, RecentWordsStore, StatsStore } from '@wordfall/content-client';

/**
 * TEMPORARY placeholder for `@wordfall/content-client`'s `Settings`/
 * `SettingsStore`/`KeyValueSettingsStore` (Task H0 — SettingsStore — is a
 * sibling task not yet merged into this worktree as of H1; per the H global
 * constraints, "SettingsStore is NEW in H0 and frozen thereafter"). This
 * block is copied verbatim from H0's frozen contract
 * (.superpowers/sdd/task-H0-brief.md) and its implementation mirrors
 * `packages/content-client/src/stats-store.ts`'s conventions (as H0's own
 * brief instructs).
 *
 * The swap once H0 lands is NOT a plain import swap in the two call sites
 * (`app/_layout.tsx` and `test/fixtures.ts`) — both of those import
 * `KeyValueSettingsStore` from `'../src/lib/services'` (this module), not
 * from `@wordfall/content-client` directly. So the swap here is: delete this
 * `Settings`/`SettingsStore`/`KeyValueSettingsStore` block and replace it
 * with a re-export —
 * `export { KeyValueSettingsStore } from '@wordfall/content-client';` plus
 * `export type { Settings, SettingsStore } from '@wordfall/content-client';`
 * — so this module keeps being the one seam every call site imports
 * `KeyValueSettingsStore` through, and neither `_layout.tsx` nor
 * `test/fixtures.ts` needs to change its import source. H1's brief notes a
 * later task (H6, which owns the real settings screen) does that swap. Not
 * separately TDD'd here — it's a temporary shim standing in for a frozen
 * contract that already gets its own dedicated test coverage in H0; H1's own
 * TDD budget goes to storage.ts/Splash/motion.ts per its brief.
 */
export interface Settings {
  sound: boolean;
  haptics: boolean;
  reduceMotionOverride: boolean;
}
export interface SettingsStore {
  get(): Promise<Settings>;
  set<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void>;
}

const SETTINGS_KEY = 'settings:v1';
const DEFAULT_SETTINGS: Settings = { sound: true, haptics: true, reduceMotionOverride: false };

export class KeyValueSettingsStore implements SettingsStore {
  constructor(private readonly storage: KeyValue) {}

  async get(): Promise<Settings> {
    const raw = await this.storage.get(SETTINGS_KEY);
    if (raw === undefined) {
      return { ...DEFAULT_SETTINGS };
    }

    try {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
    } catch {
      // Corrupt persisted JSON — fall back to defaults rather than throwing
      // (mirrors every other KeyValue-backed store's read path in
      // content-client, e.g. MmkvSnapshotStore's documented reasoning).
      return { ...DEFAULT_SETTINGS };
    }
  }

  async set<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
    const current = await this.get();
    const next: Settings = { ...current, [key]: value };
    await this.storage.set(SETTINGS_KEY, JSON.stringify(next));
  }
}

/**
 * The one seam every screen (H2+) reads its dependencies through — mirrors
 * apps/web/src/app/services.tsx, plus `settings` (this platform's
 * SettingsStore — web's G6-G8 catch up with the same store in M3) and an
 * optional `rand` seam H3a's `useGameRound` accepts for deterministic E2E
 * runs (see `app/_layout.tsx` — only ever set when
 * `process.env.EXPO_PUBLIC_E2E === '1'`, never in store/production builds).
 */
export interface Services {
  repo: ContentRepository;
  recent: RecentWordsStore;
  stats: StatsStore;
  settings: SettingsStore;
  analytics: Analytics;
  rand?: () => number;
}

const ServicesContext = createContext<Services | null>(null);

export interface ServicesProviderProps {
  services: Services;
  children: ReactNode;
}

export function ServicesProvider({ services, children }: ServicesProviderProps): ReactNode {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

/** Throws when rendered outside a `ServicesProvider` — a missing provider is a wiring bug, never a valid empty state. */
export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) {
    throw new Error('useServices() must be called within a <ServicesProvider>');
  }
  return services;
}
