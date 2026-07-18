# Wordfall Mobile App — Design (Workstream H, full H1–H8 + C7)

Date: 2026-07-18 · Status: approved for planning · Expands: master plan §13 (Workstream H) + §8 C7, per the M2 swimlane. Builds on B/C/D/E/F/G (G complete at `bca30ea`).

## Context

The web app (G) proved the full player loop and the airplane-mode M2-gate half. Workstream H ships the same game as an Expo/React Native app, one screen-for-screen mirror of G, consuming the identical frozen packages (game-core, game-hooks, content-client, design-tokens' `tokens.rn.json` + `gallows.json`, analytics types).

Decisions made with stakeholder (2026-07-18):
1. **JS-first + CI-native.** This machine has no Xcode/Android SDK/Maestro. All development and TDD happens at the JS level (jest-expo + RNTL, Metro proof via `expo export`, Expo Go on a physical phone for manual dev). The native build + Maestro airplane-mode E2E run in CI (ubuntu + Android emulator). Real-device checks become manual checkpoint **CP4**.
2. **Full scope H1–H8** (not just the P0 cut): settings, hint/streak, and sound/haptics ship now. Prerequisite **C7 (SettingsStore)** is pulled forward as the opening task. The web's G6–G8 catch up in M3 using the same store.

## Frozen inputs (not revisited)

Same contracts as G: `useCategories`/`useGameRound`/`useContentSync`, `ApiContentRepository(baseUrl, fetchFn, store, seed)`, `MmkvSnapshotStore`/`MmkvKeyValue` (over injected `MmkvLike`), `parseSnapshot` via content-client, seed at `@wordfall/content-client/seed/seed.json`, §4 design system (tokens.rn.json values identical to web), announcement/label string formats exactly as G pinned them ("8 letters, 2 words, R revealed"; "Correct — A appears 2 times"; etc. — including G's final-review grammar notes, to be fixed on both platforms together in M3).

## Decisions made in this design

1. **Expo CNG (prebuild), no committed native dirs.** Current stable Expo SDK, expo-router file routes (`index` splash, `categories`, `play/[categoryId]`, `settings`), Hermes. Local dev = Expo Go; native binaries generated only in CI via `expo prebuild --platform android` + Gradle.
2. **Dual storage adapter at the composition root.** Native builds: real `react-native-mmkv` behind the frozen `MmkvLike` port. Expo Go (cannot load native modules): in-memory `MmkvLike` shim — no persistence across dev restarts, documented dev-only limitation. Persistence logic is already unit-tested in content-client; CI E2E exercises real MMKV.
3. **jest-expo + @testing-library/react-native** for `apps/mobile` (vitest cannot host RN). Root turbo gate grows to 33/33; the runner difference is invisible to turbo.
4. **Reanimated 3 for all motion**, durations from `tokens.rn.json` through one `motion.ts` helper that zeroes everything when OS reduce-motion is on (`AccessibilityInfo`/`useReducedMotion`) OR the C7 `reduceMotionOverride` is set (wired in H6).
5. **Explicit pending-animation counter replaces the web's `getAnimations` settle-gate.** A small context (`begin()`/`end()`, introduced in H3b) that only round-relevant finite animations register (gallows stroke, reveal cascade). H4's overlay mounts when `status !== 'playing'` AND count === 0. Infinite animations (pulse, skeleton shimmer) never register — the web's G4 deadlock class is impossible by construction.
6. **Custom Reanimated confetti burst** (~24 particles, 1.2 s, category-hue shades) — no third-party confetti dependency.
7. **Maestro E2E with a deterministic pick.** E2E builds (`EXPO_PUBLIC_E2E=1`) inject `rand: () => 0` into the hook deps, so round 1 picks the first eligible Animals word (LION) and round 2 (after recents exclusion) picks TIGER — Maestro flows hardcode the guess scripts (win LION; lose TIGER via 6 absent letters). An invisible `testID="e2e-answer"` text also carries the answer for debugging. Both seams render/apply ONLY under `EXPO_PUBLIC_E2E==='1'`; production builds never set it.
8. **Gallows fallback tier wired now, tuned at CP4.** `deviceTier.ts`: `simplified` when `expo-device` total memory < 3 GB (overridable seam). Simplified = static strokes (no draw-on animation). Real-device fps data at CP4 adjusts the threshold.
9. **Cold-start marks now, measurement at CP4.** `react-native-performance` marks around launch → first interactive frame; the ≤2.0 s budget is enforced on reference hardware at M3, not in CI.
10. **Sound assets are generated + committed.** `scripts/make-sounds.ts` synthesizes five short WAV blips (<10 KB each: key, correct, wrong, win, lose); expo-av plays them behind the H6 sound toggle, module lazy-loaded on first enabled use. Haptics via expo-haptics behind the haptics toggle (`useHaptics` no-ops when disabled).

## Architecture

`apps/mobile` (workspace `@wordfall/mobile`, joins root gate for lint/typecheck/test):

- `app/_layout.tsx` — providers (services context identical shape to web's `useServices`), sync mount, theme (Night background).
- `app/index.tsx` (splash + returning-player push), `app/categories.tsx`, `app/play/[categoryId].tsx`, `app/settings.tsx`.
- `src/components/` — CategoryTile/Skeleton/Error/Empty, WordBoard/LetterSlot, Keyboard/KeyCap, LivesHearts, HintLine, GallowsFigure, ResultOverlay, ConfettiBurst, RevealLetterButton, StreakBadge.
- `src/lib/` — `storage.ts` (dual adapter), `analytics.ts` (Noop), `returning.ts`, `motion.ts`, `deviceTier.ts`, `animation-pending.ts`, `announcements.ts` (same builder strings as web), `sound.ts` (SoundManager + expo-av impl), `haptics.ts`.
- `metro.config.js` — pnpm-monorepo-aware (watchFolders = repo root); **the Metro/pnpm/raw-TS pipeline is the top risk and is spiked first inside H1** (`expo export` must bundle a workspace import before anything else is built).
- CI: `mobile-export` job (Metro proof on every push) and `mobile-e2e` job (prebuild → Gradle → emulator → Maestro incl. `setAirplaneMode`), both outside the root gate; e2e on main pushes + manual dispatch.

## Task breakdown and waves

Wave 1: **H0 (=C7)** SettingsStore in content-client (KeyValue-port, TDD; commit message `feat(content): persisted settings store`) ∥ **H1** scaffold + Metro spike + composition root + splash/redirect + jest harness + CI export job.
Wave 2 (disjoint files): **H2** category grid · **H3a** board/keyboard/lives/hint + Play wiring (abandon-on-unmount, returning flag, hue, e2e seams) · **H6** settings screen (consumes H0; wires reduceMotionOverride into motion.ts).
Wave 3: **H3b** Reanimated gallows (from gallows.json lengths) + cascade + pulse + `announceForAccessibility` + fallback tier + pending-counter context.
Wave 4: **H4** ResultOverlay (Modal, accessibilityViewIsModal, pending-gated) + confetti burst.
Wave 5: **H7** RevealLetterButton + StreakBadge (F-END-04) ∥ **H8** sound + haptics behind H6 toggles.
Wave 6: **H5** Maestro flows + mobile-e2e CI job + cold-start marks — closes the M2 gate's mobile half (in CI).
**CP4 (stakeholder):** real-device pass — cold start ≤2.0 s on reference mid-tier Android, haptics feel, fallback-tier threshold, EAS account (store builds themselves are K1).

## Testing strategy

RNTL component tests against real hooks over fake repos (G's discipline); accessibility props asserted per component (labels, roles, ≥44 px hit targets via style/hitSlop assertions); announcement builders unit-tested against the exact pinned strings; storage dual-adapter unit-tested (native path with a mocked react-native-mmkv, fallback path directly); deviceTier heuristic unit-tested. Maestro flows are the E2E layer (CI). No test requires local native tooling.

## Security & privacy

No secrets; `EXPO_PUBLIC_CONTENT_BASE_URL` is the public read endpoint. Both E2E seams (deterministic rand, answer testID) compiled out unless `EXPO_PUBLIC_E2E==='1'`; production/store builds never set it. No analytics transport (Noop until I1). Sounds/haptics fully off by default? — defaults: sound ON, haptics ON, reduceMotionOverride OFF (F-SET-01 semantics; OS reduce-motion always wins regardless of override).

## Out of scope

EAS build/submit + store assets (K1), real-device perf measurement (CP4/M3 gate), web G6–G8 parity (M3), I1 transport, E7/E8, deterministic-replay QA fixture (J5).

## Milestone tie-in

H5 green in CI + G5 (done) = both airplane-mode halves of the M2 gate proven. Full M2 gate demo (CMS publish → all clients, zero code changes) becomes possible on staging once CP1/CP2 land; J1 scripts it. After H: M3 polish wave (G6–G8, E7/E8, backlog, I-series).
