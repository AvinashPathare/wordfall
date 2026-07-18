import type { Analytics, AnalyticsEvent } from '@wordfall/analytics';

/**
 * Placeholder `Analytics` implementation for G1 — the real transport/offline
 * queue/install-ID lifecycle is Workstream I1's job. In dev, every tracked
 * event is logged via `console.debug` so it's visible while building later
 * screens; production builds are a silent no-op.
 */
export class NoopAnalytics implements Analytics {
  track(event: AnalyticsEvent): void {
    if (import.meta.env.DEV) {
      console.debug('[analytics]', event);
    }
  }

  reset(): void {
    if (import.meta.env.DEV) {
      console.debug('[analytics] reset');
    }
  }
}
