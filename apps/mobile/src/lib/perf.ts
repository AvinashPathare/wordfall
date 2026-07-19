/**
 * Cold-start perf marks (H5) — two timestamps, `app_launch` (this app's own
 * JS module evaluation, the earliest point `app/_layout.tsx` gets to run —
 * marked at that module's own top level, not from inside a component) and
 * `first_interactive` (the first real screen has actually mounted — marked
 * from a `RootLayout` effect once the font-load gate passes and the `Stack`
 * renders its first route; see that file's own doc comment for why an effect
 * there is a faithful proxy for "first screen mounted" without this task's
 * file discipline needing to touch any individual screen file). `Date.now()`
 * is the only requirement — millisecond resolution is exactly what a
 * "cold start took ~N ms" metric needs; nothing here needs sub-millisecond
 * precision.
 *
 * **Why not `react-native-performance`** (this task's brief explicitly
 * sanctions a hand-rolled fallback when that package is unmaintained/
 * incompatible with the installed RN version — documenting that call here):
 * it ships a REAL native module (Android Java + a `TurboModuleRegistry`
 * binding, iOS Obj-C), and its published 6.0.0 `android/build.gradle` wires
 * the New-Architecture path through a raw `ndkBuild` referencing
 * `${nodeModules}/react-native/ReactAndroid` — the pre-monorepo-restructure
 * RN Android source layout — alongside a root buildscript still pinned to
 * `com.android.tools.build:gradle:7.0.4` and the long-shut-down `jcenter()`
 * repository (verified by unpacking the published tarball, not by reading
 * its README). This app is on RN 0.86, well past that build layout. This
 * machine has no Android SDK/JDK to compile and prove that native path
 * either way (see the H5 brief's own "CRITICAL context"), and this is the
 * LAST task of the mobile workstream — no follow-up task exists to absorb a
 * broken native Gradle build discovered only once this lands on CI. A real
 * native dependency whose own build script targets a stale RN Android layout
 * is not a risk worth taking for two timestamps and a subtraction.
 * `Date.now()` needs no native module and no autolinking, and keeps this
 * file trivially unit-testable with a plain injected function — no
 * native-module mocking required at all (`test/perf.test.ts`).
 *
 * **`getColdStartMs()`** is consumed by the future I1 analytics event
 * `app_open` (§3.4 payload shape: `{ name: 'app_open', coldStartMs: number
 * }`) — this module only ever produces the number; I1 owns wiring it into
 * `Analytics.track()` (this task's file discipline doesn't extend to
 * `src/lib/analytics.ts` or the `Analytics`/event-shape contracts).
 *
 * **I1's `app_open.coldStartMs` wiring must NOT present this figure as
 * full-process cold start** (H5 review finding) — `app_launch` is marked at
 * `_layout` module-eval, which is already after native process start, JS
 * engine boot, and bundle load have all completed (see this file's own
 * first paragraph above), so `getColdStartMs()` only ever measures the
 * in-JS remainder from there to first-interactive; the true ≤2.0s
 * cold-start promise is measured end-to-end, on-device, at the CP4 gate —
 * not derived from this delta.
 */

interface PerfMarks {
  app_launch: number | undefined;
  first_interactive: number | undefined;
}

const marks: PerfMarks = {
  app_launch: undefined,
  first_interactive: undefined,
};

/** Records `app_launch` — a no-op if already recorded (first call wins). */
export function markAppLaunch(now: () => number = Date.now): void {
  if (marks.app_launch === undefined) {
    marks.app_launch = now();
  }
}

/** Records `first_interactive` — a no-op if already recorded (first call wins). */
export function markFirstInteractive(now: () => number = Date.now): void {
  if (marks.first_interactive === undefined) {
    marks.first_interactive = now();
  }
}

/**
 * `first_interactive - app_launch` in milliseconds, once both marks have
 * landed — `null` before then (either mark still pending).
 */
export function getColdStartMs(): number | null {
  if (marks.app_launch === undefined || marks.first_interactive === undefined) {
    return null;
  }
  return marks.first_interactive - marks.app_launch;
}

/** Test-only reset — clears both marks so each test starts from a clean slate. */
export function __resetPerfMarksForTest(): void {
  marks.app_launch = undefined;
  marks.first_interactive = undefined;
}
