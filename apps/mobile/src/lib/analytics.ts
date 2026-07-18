import type { Analytics, AnalyticsEvent } from '@wordfall/analytics';

/**
 * Placeholder `Analytics` implementation — mirrors apps/web's
 * `NoopAnalytics` (src/lib/analytics.ts). The real transport/offline
 * queue/install-ID lifecycle is Workstream I1's job. In dev, every tracked
 * event is logged via `console.debug` so it's visible while building later
 * screens; production/store builds are a silent no-op (`__DEV__` is the RN
 * equivalent of web's `import.meta.env.DEV`).
 */
export class NoopAnalytics implements Analytics {
  track(event: AnalyticsEvent): void {
    if (__DEV__) {
      console.debug('[analytics]', event);
    }
  }

  reset(): void {
    if (__DEV__) {
      console.debug('[analytics] reset');
    }
  }
}
