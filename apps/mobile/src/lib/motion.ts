import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { tokens } from '@wordfall/design-tokens';

/**
 * The one seam every animated component reads its durations through (H
 * global constraint: "ALL durations flow through src/lib/motion.ts"). H1
 * wired the OS reduce-motion check; H6 (this change) adds the
 * `reduceMotionOverride` input read from the settings store (OS always wins
 * — the override can only further reduce, never re-enable motion the OS
 * turned off).
 *
 * **Propagation design (H6):** `useMotion()` keeps its H1 zero-argument
 * signature (backward-compatible — no consumer has to change) and instead
 * subscribes to a tiny module-level observable: `setReduceMotionOverride()`
 * updates one shared boolean and notifies every mounted `useMotion()`
 * instance app-wide, the same way a global store would, without needing a
 * React context/provider (which would have to be wired into `app/_layout.tsx`
 * — outside H6's file discipline). The settings screen
 * (`app/settings.tsx`) calls `setReduceMotionOverride()` right after it
 * successfully persists the `reduceMotionOverride` field via
 * `SettingsStore.set()`, so every currently-mounted animated screen picks up
 * the change live, in the same session, with no remount required.
 *
 * **Known gap, flagged for the orchestrator:** this module has no access to
 * a `SettingsStore` instance by itself (that only exists behind
 * `useServices()`, injected at the composition root), so the module-level
 * override starts at its default (`false`) on every fresh app launch,
 * regardless of what was last persisted. `app/_layout.tsx` needs one extra
 * line added post-merge — after `buildServices()` — to seed the session
 * state from the persisted value once at startup:
 * `void services.settings.get().then((s) => setReduceMotionOverride(s.reduceMotionOverride));`
 * Not done here: `_layout.tsx` is outside H6's touched-files list, and H2/H3a
 * are editing sibling parts of this app concurrently in their own
 * worktrees — the brief calls this out explicitly ("note that _layout
 * wiring happens post-merge").
 */
export interface Motion {
  /** Letter reveal fade/scale-in duration, ms. */
  reveal: number;
  /** Keypress press-in duration, ms. */
  keypress: number;
  /** Gallows stroke draw-on duration, ms. */
  stroke: number;
  /** Delay before the result overlay enters, ms. */
  overlayDelay: number;
  /** General-purpose transition duration cap, ms. */
  transition: number;
  /**
   * Keypress press-in target scale factor (0–1). Deliberately NEVER zeroed
   * under reduce-motion, unlike every other field here: it's a visual
   * design constant (how small a key gets while pressed), not a duration —
   * zeroing it would shrink the key to nothing instead of skipping an
   * animation. With `keypress` already 0 under reduce-motion, a consumer
   * that animates toward this value gets there instantly rather than not
   * at all, which is the correct "reduced motion" reading: no animated
   * movement, not a broken/invisible key.
   */
  scale: number;
}

const FULL_MOTION: Motion = {
  reveal: tokens.motion.reveal,
  keypress: tokens.motion.keypress,
  stroke: tokens.motion.stroke,
  overlayDelay: tokens.motion.overlayDelay,
  transition: tokens.motion.transitionMax,
  scale: tokens.motion.keypressScale,
};

const ZERO_MOTION: Motion = {
  ...FULL_MOTION,
  reveal: 0,
  keypress: 0,
  stroke: 0,
  overlayDelay: 0,
  transition: 0,
};

type OverrideListener = (value: boolean) => void;

/** Module-level (app-wide, not per-hook-instance) current override state — see the propagation design note above `Motion`. */
let currentOverride = false;
const overrideListeners = new Set<OverrideListener>();

/**
 * Sets the live `reduceMotionOverride` value read by every currently-mounted
 * `useMotion()` instance. Called by `app/settings.tsx` right after
 * `SettingsStore.set('reduceMotionOverride', value)` resolves (so the
 * in-session behavior always matches what was just durably persisted), and
 * intended to also be called once at startup by `app/_layout.tsx` (see the
 * "known gap" note above) to seed the session from the last-persisted value.
 * A no-op when the value isn't actually changing, so it never triggers a
 * redundant re-render/notification pass.
 */
export function setReduceMotionOverride(value: boolean): void {
  if (currentOverride === value) {
    return;
  }
  currentOverride = value;
  overrideListeners.forEach((listener) => listener(value));
}

/** The current module-level override value — mainly for tests and for `_layout.tsx`'s future startup-seeding read. */
export function getReduceMotionOverride(): boolean {
  return currentOverride;
}

function subscribeReduceMotionOverride(listener: OverrideListener): () => void {
  overrideListeners.add(listener);
  return () => {
    overrideListeners.delete(listener);
  };
}

/**
 * Resolves to `FULL_MOTION` synchronously on first render (the common case
 * — most devices don't have reduce-motion on, and `AccessibilityInfo`'s own
 * check is asynchronous), then flips to `ZERO_MOTION` if
 * `AccessibilityInfo.isReduceMotionEnabled()` resolves `true`, OR if the
 * live `reduceMotionOverride` (see `setReduceMotionOverride` above) is
 * `true`. The two sources are combined with OR, never AND/XOR: that's what
 * makes the OS win unconditionally (OS `true` -> zero, override value
 * irrelevant) while the override can only ever add reduction on top,
 * never re-enable motion the OS already turned off.
 */
export function useMotion(): Motion {
  const [reduceMotion, setReduceMotion] = useState(false);
  const [override, setOverride] = useState(currentOverride);

  useEffect(() => {
    let cancelled = false;

    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (!cancelled && enabled) {
        setReduceMotion(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => subscribeReduceMotionOverride(setOverride), []);

  return reduceMotion || override ? ZERO_MOTION : FULL_MOTION;
}
