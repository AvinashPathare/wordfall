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
 *
 * **I-1 fix (final review of Workstream H):** the OS arm used to be resolved
 * PER `useMotion()` INSTANCE, inside a mount-only effect that always seeded
 * `useState(false)` regardless of what any earlier instance had already
 * learned — so a freshly-mounted mount-time one-shot animation
 * (`RevealedLetter`, `src/components/LetterSlot.tsx`; `Particle`,
 * `src/components/ConfettiBurst.tsx`) that reads `motion` in ITS OWN
 * mount-only effect, on the SAME commit it mounts, always saw full motion at
 * least once even with OS reduce-motion on — that effect never re-runs, so a
 * correction one tick later was already too late. Fixed the exact same way
 * `currentOverride` above already works: a module-level cache
 * (`osReduceMotion`), resolved ONCE via `AccessibilityInfo.isReduceMotionEnabled()`
 * at module load (the earliest point this value can possibly be known), kept
 * live afterward via `AccessibilityInfo.addEventListener('reduceMotionChanged', ...)`
 * (a user flipping the OS setting while the app is running still propagates,
 * with no remount needed), and read SYNCHRONOUSLY by every `useMotion()`
 * instance's initial `useState` — both arms (OS and override) now seed
 * synchronously from their respective module-level caches, so a mount-only
 * effect reading `motion` on its very first commit already sees the correct
 * answer.
 *
 * ACCEPTED RESIDUAL (M3-1 review): the cache is only *queried* at module
 * load — until that first native promise resolves (a few ms into a cold
 * start), `osReduceMotion` is still `false`, so a one-shot animation that
 * mounts inside that window can play once under OS reduce-motion. RN exposes
 * no synchronous read for this preference, so the window is unclosable from
 * JS; in practice fonts/splash gating means no round UI mounts that early.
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

/** Module-level (app-wide, not per-hook-instance) cache of the OS reduce-motion answer — see the I-1 fix note above `Motion`. */
let osReduceMotion = false;
const osReduceMotionListeners = new Set<OverrideListener>();

function setOsReduceMotion(value: boolean): void {
  if (osReduceMotion === value) {
    return;
  }
  osReduceMotion = value;
  osReduceMotionListeners.forEach((listener) => listener(value));
}

function subscribeOsReduceMotion(listener: OverrideListener): () => void {
  osReduceMotionListeners.add(listener);
  return () => {
    osReduceMotionListeners.delete(listener);
  };
}

/**
 * Queries `AccessibilityInfo.isReduceMotionEnabled()` and updates the
 * module-level OS cache with the answer — the exact step real module load
 * (below) runs exactly once, at the earliest point this value can possibly
 * be known. Swallows a rejected native call the same defensive way
 * `app/_layout.tsx` treats a failed settings read: falls back to (and stays
 * at) the `false` default rather than leaving the call itself
 * throwing/rejecting into the void.
 *
 * Exported (not merely internal) so `test/motion.test.ts` can deterministically
 * re-run this SAME step against a freshly-mocked
 * `AccessibilityInfo.isReduceMotionEnabled()` — mainly for tests, the same
 * carve-out `getReduceMotionOverride()` above already documents, since this
 * value is otherwise only ever set once, automatically, before any test gets
 * a chance to influence it.
 */
export function refreshOsReduceMotion(): Promise<void> {
  return AccessibilityInfo.isReduceMotionEnabled().then(setOsReduceMotion).catch(() => undefined);
}

// Real module-load population — exactly once. Kept live afterward by the OS's
// own change event, so flipping the system reduce-motion toggle while the app
// is already running still propagates to every mounted `useMotion()`
// instance, without requiring a remount.
void refreshOsReduceMotion();
AccessibilityInfo.addEventListener('reduceMotionChanged', setOsReduceMotion);

/**
 * Seeds `ZERO_MOTION`/`FULL_MOTION` SYNCHRONOUSLY from the module-level OS
 * and override caches on every render — including a freshly-mounted
 * instance's very first one (I-1 fix: see this file's top doc comment for
 * why that synchronicity matters for mount-only one-shot animations like
 * `RevealedLetter`/`Particle`). The two sources are combined with OR, never
 * AND/XOR: that's what makes the OS win unconditionally (OS `true` -> zero,
 * override value irrelevant) while the override can only ever add reduction
 * on top, never re-enable motion the OS already turned off.
 */
export function useMotion(): Motion {
  const [reduceMotion, setReduceMotion] = useState(osReduceMotion);
  const [override, setOverride] = useState(currentOverride);

  useEffect(() => subscribeOsReduceMotion(setReduceMotion), []);
  useEffect(() => subscribeReduceMotionOverride(setOverride), []);

  return reduceMotion || override ? ZERO_MOTION : FULL_MOTION;
}
