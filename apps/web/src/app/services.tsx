import { createContext, useContext, type ReactNode } from 'react';
import type { Analytics } from '@wordfall/analytics';
import type { ContentRepository, RecentWordsStore, SettingsStore, StatsStore } from '@wordfall/content-client';

/**
 * The one seam every screen (G2+) reads its dependencies through — nothing
 * downstream of the composition root constructs a `ContentRepository`,
 * `RecentWordsStore`, `StatsStore`, `SettingsStore`, or `Analytics` directly,
 * so tests can substitute lightweight in-memory fakes without touching real
 * IndexedDB.
 */
export interface Services {
  repo: ContentRepository;
  recent: RecentWordsStore;
  stats: StatsStore;
  /** F-SET-01..04 (G6/M3-4) — persisted sound/haptics/reduce-motion + reset-stats. */
  settings: SettingsStore;
  analytics: Analytics;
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
