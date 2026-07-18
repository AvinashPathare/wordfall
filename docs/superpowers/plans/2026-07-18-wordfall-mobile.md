# Wordfall Mobile App (Workstream H, H0–H8) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the feature-complete Expo/React Native Wordfall app (`apps/mobile`) — splash → grid → full round with Reanimated juice → overlays → settings/hint/streak/sound/haptics — with the Maestro airplane-mode E2E running in CI (the mobile half of the M2 gate).

**Architecture:** Screen-for-screen mirror of `apps/web` over the identical frozen packages. Expo CNG (no committed native dirs), expo-router, Hermes. Dual storage adapter (real MMKV in native builds, in-memory shim in Expo Go). Explicit pending-animation counter replaces the web's `getAnimations` settle-gate. JS-first: all TDD local (jest-expo + RNTL); native build + Maestro only in CI.

**Tech Stack:** Current stable Expo SDK + expo-router, react-native-mmkv, react-native-svg, react-native-reanimated 3, expo-av, expo-haptics, expo-device, react-native-performance, jest-expo + @testing-library/react-native, Maestro (CI), reactivecircus/android-emulator-runner (CI).

## Global Constraints

- **Frozen contracts consumed, never modified** (same list as G's plan; `SettingsStore` is NEW in H0 and frozen thereafter). Implementers READ the actual source before wiring; source wins over plan sketches; discrepancies reported.
- **State = the shared hooks only.** Screen-local `useState` for view concerns is fine.
- **Tokens only** via `@wordfall/design-tokens` (TS exports / `tokens.rn.json`). Category hue is payload data, passed as props/context — never hardcoded. Never hardcode a hex that exists as a token.
- **Motion:** Reanimated 3, transform/opacity only, token durations (reveal 180, keypress 90/0.92, stroke 500, overlay-delay 550, transitions ≤300); ALL durations flow through `src/lib/motion.ts`, which returns 0 when OS reduce-motion is on OR `reduceMotionOverride` is set (OS always wins; override can only further reduce, never re-enable).
- **A11y:** per-key state `accessibilityLabel`s ("Letter A — not yet guessed / correct / wrong"), board summary label (G's exact format), guess/result announcements via `AccessibilityInfo.announceForAccessibility` using G's exact builder strings, `accessibilityViewIsModal` on the overlay, ≥44 pt targets, wrong keys dimmed AND struck (line-through text style — never color-only).
- **Wrap between word groups only.**
- **E2E seams** (deterministic `rand: () => 0` + `testID="e2e-answer"`) active ONLY when `process.env.EXPO_PUBLIC_E2E === '1'`; store/production builds never set it.
- **Root gate** `pnpm turbo lint typecheck test` green after every task (33/33 once apps/mobile joins). Maestro/e2e and `expo export` are CI jobs OUTSIDE the gate.
- **jest-expo** is the test runner for apps/mobile only; do not touch the shared vitest preset.
- No secrets; `EXPO_PUBLIC_CONTENT_BASE_URL` default `''` (same-origin placeholder; staging URL arrives post-CP1).
- Exact commit messages per task; trailer `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`; commits on `main` (via worktree cherry-picks).

---

### Task H0: SettingsStore (C7 pulled forward, `packages/content-client`)

**Files:**
- Create: `packages/content-client/src/settings-store.ts`, `packages/content-client/test/settings-store.test.ts`
- Modify: `packages/content-client/src/index.ts` (export)

**Interfaces (frozen after this task):**
```ts
export interface Settings { sound: boolean; haptics: boolean; reduceMotionOverride: boolean }
export interface SettingsStore {
  get(): Promise<Settings>;                       // defaults: { sound: true, haptics: true, reduceMotionOverride: false }
  set<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void>;
}
export class KeyValueSettingsStore implements SettingsStore { constructor(kv: KeyValue) }  // storage key 'settings:v1', whole-object JSON
```

- [ ] Step 1: Failing tests — fresh store returns defaults; `set('sound', false)` persists (new store instance over same kv reads it back); partial stored JSON merges over defaults (forward-compat); corrupted JSON falls back to defaults (no throw).
- [ ] Step 2: Run `pnpm --filter @wordfall/content-client test` → RED. Implement minimally over the existing `KeyValue` port (mirror `stats-store.ts` conventions). → GREEN.
- [ ] Step 3: Export from index.ts; root gate green. Commit: `feat(content): persisted settings store`

---

### Task H1: Expo scaffold, Metro spike, composition root, splash

**Files:**
- Create: `apps/mobile/` — `package.json`, `app.json` (expo config: name Wordfall, slug wordfall, scheme wordfall, backgroundColor `#20132B`, `newArchEnabled` per SDK default), `metro.config.js`, `babel.config.js`, `tsconfig.json`, `eslint.config.cjs` (createAppConfig), `jest.config.js` (jest-expo preset), `app/_layout.tsx`, `app/index.tsx`, `app/categories.tsx` (placeholder), `app/play/[categoryId].tsx` (placeholder), `app/settings.tsx` (placeholder), `src/lib/{services.tsx,storage.ts,analytics.ts,returning.ts,motion.ts}`, `test/{splash.test.tsx,storage.test.ts,fixtures.ts}`
- Modify: `.github/workflows/ci.yml` (add `mobile-export` job: `pnpm --filter @wordfall/mobile exec expo export --platform android --output-dir dist-export`)

**Interfaces:** `ServicesProvider`/`useServices(): { repo, recent, stats, settings, analytics }` (adds `settings: SettingsStore` vs web); `markRoundCompleted`/`hasCompletedRound`; `useMotion(): { reveal, keypress, stroke, overlayDelay, transition, scale }` (zeroed under reduce-motion; H6 adds the override input); routes with placeholders so H2/H3a/H6 touch only their own files.

- [ ] **Step 1 — Metro/pnpm spike (do FIRST, before any feature code):** scaffold the minimal Expo app, add `metro.config.js` per current Expo monorepo guidance (`getDefaultConfig` + `watchFolders: [repo root]`, `resolver.nodeModulesPaths` incl. root), import one workspace symbol (`parseSnapshot` from `@wordfall/content-client`) in `app/index.tsx`, run `expo export --platform android`. A bundle must be produced. If pnpm's isolated layout breaks resolution, the sanctioned fallback is a repo-root `.npmrc` with `node-linker=hoisted` — but ONLY if the default fails; report which path was taken and why. This spike's outcome gates everything else.
- [ ] Step 2: Storage dual adapter (TDD): `storage.ts` exports `createMmkvLike(): MmkvLike` — tries `require('react-native-mmkv')` (new `MMKV()` wrapped to the `MmkvLike` shape — READ `packages/content-client/src/mmkv-snapshot-store.ts` for the exact port); on module-not-found returns an in-memory Map-backed `MmkvLike` and logs one dev warning. Tests: native path with a jest-mocked react-native-mmkv; fallback path (mock require failure) satisfies the port contract (set/getString/delete round-trip).
- [ ] Step 3: Composition root in `_layout.tsx`: seed via `parseSnapshot` (loud throw), `ApiContentRepository(process.env.EXPO_PUBLIC_CONTENT_BASE_URL ?? '', fetch, new MmkvSnapshotStore(mmkv), seed)` (READ api-repository.ts — unbound fetch is safe, verified in G), `MmkvKeyValue`-backed recent/stats/settings stores, NoopAnalytics, sync mount (`useContentSync`), `rand: () => 0` injected into services ONLY when `EXPO_PUBLIC_E2E==='1'` (exposed as `services.rand?`). Dark theme root view (Night bg).
- [ ] Step 4: Splash (TDD, RNTL + real router or mocked `useRouter` — mirror whichever expo-router testing pattern jest-expo supports; report choice): brand + Play button ≥44pt → `/categories` push; returning player pushes on mount (back still reaches splash — assert router.push not replace); a11y label on the button.
- [ ] Step 5: `motion.ts` (TDD): token values from `@wordfall/design-tokens` TS exports; `useMotion()` zeroes all when `AccessibilityInfo.isReduceMotionEnabled` resolves true (jest-mock it) — override input added in H6.
- [ ] Step 6: jest + lint + typecheck wired into turbo (scripts named exactly `lint`/`typecheck`/`test`); root gate 33/33; `mobile-export` CI job added. Commit: `feat(mobile): expo app shell, composition root, routing and seed wiring (H1)`

---

### Task H2: Category grid

**Files:** Create `src/components/{CategoryTile,SkeletonTile,ErrorState,EmptyState}.tsx`, `test/categories.test.tsx` · Modify `app/categories.tsx`

**Interfaces:** consumes `useCategories(repo)`; `CategoryTile { category, onOpen }`. Grid: `FlatList` `numColumns={width < 600 ? 2 : 3}` via `useWindowDimensions` (re-keyed on change), gap via columnWrapperStyle.

- [ ] Step 1: Failing RNTL tests — real `useCategories` over fake repos (G2's exact repo-fake patterns, ported): loading = 6 skeletons; error = message + Retry re-invoking sync (assert syncCalls 0→1); empty = friendly copy; ready = tile per category (emoji + name, hue accent from `category.color` prop-driven style, press → router push `/play/animals`); tiles ≥44pt with accessibilityRole button + label; settings gear entry in header navigating `/settings`.
- [ ] Step 2: Implement (Panel bg tiles, Fredoka via system fallback until fonts task — NOTE: load Fredoka/Inter via `expo-font` + `@expo-google-fonts/fredoka`/`inter` in this task, splash-blocking per Expo idiom). → GREEN. Root gate. Commit: `feat(mobile): category grid with loading, error and empty states (H2)`

---

### Task H3a: Board, keyboard, lives, hint line, Play wiring

**Files:** Create `src/components/{WordBoard,LetterSlot,Keyboard,KeyCap,LivesHearts,HintLine}.tsx`, `test/{word-board,keyboard,play-screen}.test.tsx` · Modify `app/play/[categoryId].tsx`

**Interfaces:** identical prop shapes to web's G3a components (WordBoard `{words, …}`, KeyCap `{letter, state, onPress}`, etc.); Play consumes `useGameRound({repo, recent, stats, analytics, rand: services.rand}, categoryId)`.

- [ ] Step 1: Failing tests — WordBoard: group Views with `flexDirection:'row'` inside a wrapping board (`flexWrap:'wrap'`), groups never split (single row View per group), punct cells pre-filled + `accessibilityElementsHidden`, board `accessibilityLabel` in G's exact format (STAR WARS example pinned verbatim). KeyCap: tri-state labels exact; wrong = disabled + opacity + `textDecorationLine:'line-through'` (assert style); ≥44pt. Play: real hooks over fakes; guess flows; hearts drain; unknown category → `router.replace('/categories')`; abandon() on unmount only mid-round; `markRoundCompleted()` on end; `testID="e2e-answer"` Text rendered ONLY under `EXPO_PUBLIC_E2E==='1'` (test both via env stub); category hue resolved via `repo.getCategories()` with cancelled-flag safety.
- [ ] Step 2: Implement minimally. → GREEN. Root gate. Commit: `feat(mobile): gameplay board, keyboard and lives (H3a)`

---

### Task H3b: Reanimated gallows, cascade, pulse, announcements, fallback tier

**Files:** Create `src/components/GallowsFigure.tsx`, `src/lib/{animation-pending.tsx,announcements.ts,deviceTier.ts}`, `test/{gallows,announcements,cascade,device-tier}.test.tsx` · Modify `app/play/[categoryId].tsx`, `src/components/{WordBoard,LetterSlot,KeyCap}.tsx`

**Interfaces (H4 consumes):** `AnimationPendingProvider` + `usePendingAnimations(): { begin(): () => void; count: number }` (begin returns its own end; ONLY finite round-relevant animations register — gallows stroke, reveal cascade; pulse/skeleton NEVER register); `buildGuessAnnouncement`/`buildResultAnnouncement` byte-identical strings to web's `apps/web/src/lib/announcements.ts` (copy the source + tests, adapt imports); `GallowsFigure { wrongCount, simplified? }`.

- [ ] Step 1: Failing tests — GallowsFigure: renders frame paths always + exactly wrongCount strokes from `@wordfall/design-tokens/gallows.json`; newest stroke uses `useAnimatedProps` dashoffset `length → 0` over `useMotion().stroke`; earlier strokes static (offset 0); `simplified` renders all visible strokes statically (no animated props); accessibility label "3 of 6 wrong guesses". Mock reanimated per jest-expo idiom (`react-native-reanimated/mock` or jest-expo's setup) — assert props/structure, not real animation timing.
- [ ] Step 2: Failing tests — cascade (newly-revealed slots get `index*40ms` delay wiring; old slots untouched on re-render — port G3b's ref-diff approach), pulse (exactly one distinct unrevealed letter AND status playing → pulse wrapper active; Reanimated repeat, never registered in pending counter), keypress scale on KeyCap press-in (90ms/0.92 through useMotion), announcements: `AccessibilityInfo.announceForAccessibility` spied — called with exact built strings per outcome incl. win/lose routing (port G3b's outcome derivation via pure `guessLetter` re-run).
- [ ] Step 3: Failing tests — pending counter (begin/end updates count; double-end safe; provider isolated per Play mount) and deviceTier (`totalMemory < 3GB → simplified`, missing totalMemory → false, override param wins).
- [ ] Step 4: Implement all. → GREEN. Root gate. Commit: `feat(mobile): reanimated gallows, reveal cascade and accessibility announcements (H3b)`

---

### Task H4: Result overlay + confetti

**Files:** Create `src/components/{ResultOverlay,ConfettiBurst}.tsx`, `test/overlay.test.tsx` · Modify `app/play/[categoryId].tsx`

- [ ] Step 1: Failing tests — overlay mounts ONLY when `status !== 'playing'` AND `usePendingAnimations().count === 0` (drive with a test double registering/ending a fake animation: absent while count>0, present after); RN `Modal` transparent + `accessibilityViewIsModal`; result announced (`announceForAccessibility` with the result string — once); win variant renders ConfettiBurst (24 particles, 1.2s, hue prop with gold fallback) + streak slot placeholder; lose shows full answer, missed letters (distinct unrevealed) styled Wrong-pink + underline + accessible "Missed letters: E, R" summary; Play again → `playAgain()` + overlay unmounts on status returning to 'playing' (tested); Categories → router; buttons ≥44pt; entrance uses overlayDelay token via useMotion.
- [ ] Step 2: Implement (ConfettiBurst: N Reanimated views, randomless deterministic spread — index-derived angles, no Math.random — falling/fading 1.2s, unmount cleans up). → GREEN. Root gate. Commit: `feat(mobile): result overlay with animation-pending gating and confetti (H4)`

---

### Task H6: Settings screen (parallel with wave 2)

**Files:** Create `src/components/SettingRow.tsx`, `test/settings.test.tsx` · Modify `app/settings.tsx`, `src/lib/motion.ts` (override input), `src/lib/services.tsx` (expose settings store — if not already from H1)

- [ ] Step 1: Failing tests — three switches (sound/haptics/reduce motion) read from `SettingsStore.get()` and persist via `set` (fake kv-backed real store); reduceMotionOverride=true → `useMotion()` durations 0 even when OS says no-reduce (and OS-reduce still wins when override false); Reset stats → confirmation (`Alert.alert` spied) → `stats.resetAll()`; About section: app version via `expo-constants`, static Privacy/Licenses link rows (URLs: placeholder `https://wordfall.app/privacy` + expo licenses note — K2 supplies real page); every row ≥44pt with proper `accessibilityRole switch/button` + labels.
- [ ] Step 2: Implement. → GREEN. Root gate. Commit: `feat(mobile): settings screen with persisted toggles (H6)`

---

### Task H7: Hint button + streak badge

**Files:** Create `src/components/{RevealLetterButton,StreakBadge}.tsx`, `test/hint-streak.test.tsx` · Modify `app/play/[categoryId].tsx`, `src/components/ResultOverlay.tsx`

- [ ] Step 1: Failing tests — RevealLetterButton on Play: calls the hook's `useHint()`; disabled (+dimmed) once `hintUsed` or round over; label "Reveal a letter" + announces the revealed letter (builder string "Hint — R revealed"; add builder + test, keep byte-parity file comment for web's M3 port); StreakBadge on WIN overlay: reads `stats.get(categoryId)` (streak, bestStreak), renders "Streak: 3 · Best: 7" (F-END-04), absent on lose; accessible label.
- [ ] Step 2: Implement. → GREEN. Root gate. Commit: `feat(mobile): hint reveal button and streak badge (H7)`

---

### Task H8: Sound + haptics (parallel with H7)

**Files:** Create `src/lib/{sound.ts,haptics.ts}`, `scripts/make-sounds.ts`, `assets/sounds/{key,correct,wrong,win,lose}.wav` (generated + committed, <10KB each), `test/{sound,haptics}.test.ts` · Modify `app/play/[categoryId].tsx` (cue wiring), `src/components/KeyCap.tsx` (key cue via prop/callback — keep components dumb: cues fire from Play's handlers, NOT inside KeyCap)

**Interfaces:** `SoundManager { play(cue: 'key'|'correct'|'wrong'|'win'|'lose'): void }`; `createSoundManager(settings: SettingsStore): SoundManager` — lazy-loads expo-av on first play with sound enabled; `useHaptics(settings)` → `{ tick(kind: 'wrong'|'win'|'lose') }` no-op when disabled.

- [ ] Step 1: `make-sounds.ts` (pure node, no deps): synthesize five sine-envelope WAVs (44.1kHz 16-bit mono, 80–250ms), write to assets/sounds, commit outputs. Unit test: files exist, RIFF header valid, <10KB.
- [ ] Step 2: Failing tests — sound: expo-av mocked; play() with sound=false never loads/plays; first enabled play lazy-loads once; correct cue per event. Haptics: expo-haptics mocked; wrong guess → impact tick only when haptics=true; win/lose notifications. Wiring: Play fires key/correct/wrong/win/lose cues from guess outcomes + round end (reuse the outcome derivation already in Play).
- [ ] Step 3: Implement. → GREEN. Root gate. Commit: `feat(mobile): sound cues and haptics behind settings toggles (H8)`

---

### Task H5: Maestro E2E + CI native build + cold-start marks (LAST)

**Files:** Create `.maestro/{offline-round.yaml,shell.yaml,settings-hint.yaml}`, `apps/mobile/src/lib/perf.ts` · Modify `.github/workflows/ci.yml` (add `mobile-e2e` job), `app/_layout.tsx` (perf marks)

- [ ] Step 1: `perf.ts` — `react-native-performance` marks `app_launch` → `first_interactive` (categories or splash rendered); logged via analytics `app_open.coldStartMs` derivation comment (transport is I1); unit test: marks called.
- [ ] Step 2: Maestro flows (deterministic via `EXPO_PUBLIC_E2E=1` build: `rand=()=>0` ⇒ round 1 = LION, round 2 = TIGER — VERIFY against seed order + pickWord's eligible-list construction; if the derivation differs, read `pickWord` and pin the actual first two picks in the flow comments): `offline-round.yaml` — launch, `setAirplaneMode: enabled`, relaunch (kill + open), Categories → Animals, tap L-I-O-N keys → win overlay assertion ("You won"), Play again, tap 6 absent letters (Q W X Z B C — none in TIGER) → lose overlay shows TIGER + "Missed letters"; assert no error UI. `shell.yaml` — completed round ⇒ relaunch lands on categories, back reaches splash. `settings-hint.yaml` — settings toggles persist across relaunch (native MMKV proof); hint button reveals a letter.
- [ ] Step 3: `mobile-e2e` CI job (workflow_dispatch + push main, `continue-on-error: false`, ~15–20 min): ubuntu, JDK 17 setup-java, `expo prebuild --platform android --no-install`, Gradle assembleRelease with `EXPO_PUBLIC_E2E=1`, `reactivecircus/android-emulator-runner` (api 34, arch x86_64) installing the APK + Maestro CLI, run `.maestro/`. Follow current action docs; KVM group step per runner requirements.
- [ ] Step 4: Verify locally what's verifiable: `expo export` green, all jest suites green, root gate 33/33. CI job proof runs on GitHub after push (report will note it as push-gated, mirroring CP1's deploy-gated pattern). Commit: `feat(mobile): maestro airplane-mode e2e and ci native build (H5)`

---

## Self-review record

- **Spec coverage:** design decisions 1–10 map to tasks (CNG/dual-storage/jest → H1; counter → H3b/H4; confetti → H4; deterministic Maestro + CI → H5; fallback tier → H3b; cold-start → H5; sounds → H8; C7 → H0; settings wiring → H6; hint/streak → H7). F-IDs: F-SPL (H1), F-CAT (H2), F-PLAY-03..09 (H3a/H3b), F-END-01..04 (H4/H7), F-SET-01..04 (H0/H6), F-SYNC offline (H5).
- **Placeholder scan:** clean — the two "per current docs" steps (Expo monorepo metro config, emulator-runner setup) are deliberate read-the-current-docs steps for fast-moving externals, with the acceptance state pinned (bundle produced; flows green).
- **Type consistency:** `useServices` shape consistent (adds `settings`, `rand?`); `MmkvLike` port name matches content-client; announcement builders declared byte-identical to web; pending-counter API identical between H3b (producer) and H4 (consumer).
