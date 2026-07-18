import { lazy, Suspense } from 'react';

const ConfettiImpl = lazy(() => import('./confetti-impl'));

export interface ConfettiBurstProps {
  categoryColor?: string | undefined;
}

/**
 * Thin, statically-imported wrapper around the win-only confetti effect.
 * `canvas-confetti` (and the burst logic that drives it) lives entirely in
 * `./confetti-impl`, loaded via a genuine dynamic `import()` so Vite/Rollup
 * code-splits it into its own chunk (§ global constraints — "confetti is
 * code-split from day one"; the entry bundle budget is ≤300KB gzipped and
 * a rare win-screen effect has no business inflating every page load).
 * `fallback={null}`: there's nothing to show while that chunk loads — the
 * win headline and answer are already visible from `ResultOverlay` itself.
 */
export function ConfettiBurst({ categoryColor }: ConfettiBurstProps): React.JSX.Element {
  return (
    <Suspense fallback={null}>
      <ConfettiImpl categoryColor={categoryColor} />
    </Suspense>
  );
}
