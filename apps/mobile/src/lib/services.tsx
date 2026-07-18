import { createContext, useContext, type ReactNode } from 'react';
import type { Analytics } from '@wordfall/analytics';
import type { ContentRepository, RecentWordsStore, StatsStore } from '@wordfall/content-client';

// H0's frozen SettingsStore landed in content-client; this module remains the
// one seam every call site (`app/_layout.tsx`, `test/fixtures.ts`, H6's
// screen) imports it through, so the H1-era shim is replaced by re-exports.
export { KeyValueSettingsStore } from '@wordfall/content-client';
export type { Settings, SettingsStore } from '@wordfall/content-client';
import type { SettingsStore } from '@wordfall/content-client';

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
