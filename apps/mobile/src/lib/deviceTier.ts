import * as Device from 'expo-device';

const SIMPLIFIED_MEMORY_THRESHOLD_BYTES = 3 * 1024 ** 3;

/**
 * Low-memory device fallback tier (H3b ground truth). Devices reporting
 * less than 3GB of total RAM get `GallowsFigure`'s `simplified` rendering
 * (every visible stroke drawn statically — no `useAnimatedProps`
 * draw-on) to avoid taxing constrained hardware with SVG animation.
 *
 * `expo-device`'s `Device.totalMemory` is `null` when it can't be
 * determined (its own doc comment) — treated the same as "unknown", which
 * resolves to `false` (NOT simplified): most devices aren't
 * memory-constrained, so the safer default on missing data is full motion,
 * not unconditionally degrading everyone's experience.
 *
 * `override`, when passed, wins outright over whatever `Device.totalMemory`
 * reports — skips reading the native module entirely. Exists so a caller
 * (Play, or a future settings toggle) can force either tier without
 * touching `expo-device`, and so this function's threshold logic is
 * directly unit-testable without mocking the native module for every case.
 */
export function isSimplifiedTier(override?: boolean): boolean {
  if (override !== undefined) {
    return override;
  }

  const totalMemory = Device.totalMemory;
  if (totalMemory === null || totalMemory === undefined) {
    return false;
  }

  return totalMemory < SIMPLIFIED_MEMORY_THRESHOLD_BYTES;
}
