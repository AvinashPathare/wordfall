import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { tokens } from '@wordfall/design-tokens';

/**
 * The one seam every animated component reads its durations through (H
 * global constraint: "ALL durations flow through src/lib/motion.ts"). H1
 * only wires the OS reduce-motion check; H6 adds a `reduceMotionOverride`
 * input read from the settings store (OS always wins — the override can
 * only further reduce, never re-enable motion the OS turned off).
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

/**
 * Resolves to `FULL_MOTION` synchronously on first render (the common case
 * — most devices don't have reduce-motion on, and `AccessibilityInfo`'s own
 * check is asynchronous), then flips to `ZERO_MOTION` if
 * `AccessibilityInfo.isReduceMotionEnabled()` resolves `true`.
 */
export function useMotion(): Motion {
  const [reduceMotion, setReduceMotion] = useState(false);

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

  return reduceMotion ? ZERO_MOTION : FULL_MOTION;
}
