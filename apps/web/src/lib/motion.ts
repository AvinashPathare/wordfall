const REDUCE_MOTION_ATTR = 'data-reduce-motion';

/**
 * Single seam that flips the in-app reduce-motion override live (F-SET-01;
 * M3 design doc decision #2). Sets or removes `data-reduce-motion="true"` on
 * `<html>`, which `styles/global.css`'s kill block reacts to immediately —
 * no React re-render and no JS-side animation state to keep in sync. Unlike
 * mobile's `useMotion()` module-level observable (RN needs a JS value to
 * drive `Animated`/Reanimated durations), web's animations are pure CSS
 * driven by the `--wf-motion-*` custom properties and the
 * `prefers-reduced-motion` kill block, so the DOM attribute alone is the
 * single source of truth — every already-mounted animated element picks up
 * the change on its very next animation/transition, synchronously.
 *
 * Called from two places: `main.tsx`'s boot-seed (from persisted settings,
 * fire-and-forget) and the Settings screen's toggle handler (for an
 * immediate, synchronous UI response, ahead of — and independent of — the
 * async `SettingsStore.set()` persist).
 */
export function applyReduceMotionOverride(enabled: boolean): void {
  if (enabled) {
    document.documentElement.setAttribute(REDUCE_MOTION_ATTR, 'true');
  } else {
    document.documentElement.removeAttribute(REDUCE_MOTION_ATTR);
  }
}
