# M3 Polish Wave Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land every M3 software deliverable: mobile final-review fix-pack, web P1 screens (settings, hint+streak, sound), CMS preview + audit log + style guide, advisory publish lock, analytics transport, hygiene batch.

**Architecture:** Each task mirrors an already-reviewed sibling (mobile H6/H7/H8 are the templates for web G6/G7/G8; web's board becomes a shared package for the CMS preview). No new frozen contracts; `SettingsStore`, `KeyValue*` stores, hooks, and `parseSnapshot` are used as-is.

**Tech Stack:** Existing stack + `howler` (web sound, lazy chunk) + `expo-audio` (replaces deprecated `expo-av`). No other new dependencies; install ID uses `crypto.randomUUID()`.

**Spec:** docs/superpowers/specs/2026-07-19-m3-polish-wave-design.md

## Global Constraints

- Standing calibration: lean, no over-engineering; animation quality and game feel are the priority.
- Frozen contracts untouched: `useCategories/useGameRound/useContentSync`, `ApiContentRepository(baseUrl, fetchFn, store, seed)`, `MmkvSnapshotStore/MmkvKeyValue/IdbSnapshotStore/IdbKeyValue/KeyValueRecentWordsStore/KeyValueStatsStore`, `SettingsStore { get(): Promise<Settings>; set<K>(key, value) }` (key `settings:v1`, defaults sound `true`, haptics `true`, reduceMotionOverride `false`).
- Announcement builder FUNCTIONS and every output string stay byte-identical between `apps/web/src/lib/announcements.ts` and `apps/mobile/src/lib/announcements.ts` (doc comments legitimately differ per platform — aria-live vs AccessibilityInfo; the parity tests compare builder source + outputs, not whole files) — any change lands on both in the same task with the parity test updated.
- Motion tokens: reveal 180ms · keypress 90ms/0.92 · stroke 500ms · overlay-delay 550ms · transitions ≤300ms; all zeroed under reduced motion (OS preference always wins OR in-app override), both platforms.
- Web entry bundle ≤300 KB gz (size-limit gate); LHCI interactive ≤2500ms blocking; new web features must not regress either.
- No secrets/credentials in the repo — env-var NAMES only; analytics transports are no-ops when their key env var is absent.
- `VITE_E2E`/`EXPO_PUBLIC_E2E` seams never active in production/store builds; clients never touch the database; payloads are untrusted input.
- Verify every asserted string/selector/API against the live source before using it — do not trust this plan's quotations over the code.
- Each task: TDD (RED→GREEN where behavior changes), self-review, single conventional commit unless the task says otherwise; run the covering package tests plus `pnpm turbo run lint typecheck test` from the repo root before reporting.

---

### Task M3-1: Mobile fix-pack + cross-platform grammar fix

**Files:**
- Modify: `apps/mobile/src/lib/motion.ts` (+ its test), `apps/mobile/app/settings.tsx`, `apps/mobile/app/index.tsx`, `apps/mobile/app/play/[categoryId].tsx`, `apps/mobile/src/components/StreakBadge.tsx`, `apps/mobile/.maestro/shell.yaml`, `apps/mobile/src/lib/announcements.ts`, `apps/web/src/lib/announcements.ts`, covering tests on both apps.

**Interfaces:** No contract changes. `setReduceMotionOverride` keeps its signature.

- [ ] **Step 1 (I-1, the headline fix):** In `motion.ts`, add a module-level cache for the OS reduce-motion answer: resolve `AccessibilityInfo.isReduceMotionEnabled()` once at module load into `let osReduceMotion = false`, and subscribe to `AccessibilityInfo.addEventListener('reduceMotionChanged', …)` to keep it current and notify the existing observer so mounted consumers re-render. `useMotion()` seeds its state synchronously from the cache (both arms). Write the RED test first: mock the OS arm to `true`, render a mount-time consumer (e.g. the reveal-pop path), assert zero-duration from the FIRST commit — this is the exact blind spot the final review named (all prior zero-duration tests drove only the override arm).
- [ ] **Step 2 (.catch sweep):** Add `.catch` fallbacks-to-defaults on: `settings.tsx` mount `settings.get()` (fall back to defaults + exit loading) and its persist chain (roll back the optimistic toggle on failure), `index.tsx` `hasCompletedRound()` (treat as false), Play's `repo.getCategories()` (error state already exists — route rejection into it), `StreakBadge`'s `stats.get()` (hide badge). One small test per site where a test file already covers the component; do not build new harnesses for this.
- [ ] **Step 3 (M-1 + item 24):** Fix the stale comment at `play/[categoryId].tsx:84-85` (`handleGuess` is no longer the only `announceForAccessibility` caller — `RevealLetterButton` owns the hint sliver). Add one mid-round back-navigation step to `.maestro/shell.yaml` (navigate back to categories mid-round, then continue) so abandon-on-Stack-pop is exercised natively; keep selectors full-match compliant (verify against sources).
- [ ] **Step 4 (grammar, BOTH platforms in this commit):** In both `announcements.ts` files change the lives phrase so 1 → `"1 life left"` (plural otherwise). Keep the two files byte-identical; update the parity test and every test asserting the old string on both apps. `ResultOverlay`/web overlay copy is unaffected (verify).
- [ ] **Step 5:** Run `pnpm --filter @wordfall/mobile test`, `pnpm --filter @wordfall/web test`, root gate. Commit: `fix(mobile,web): reduce-motion os arm, catch sweep, life grammar (M3-1)`

### Task M3-2: Advisory publish lock (content service)

**Files:**
- Modify: the publish handler in `services/content` (locate the publish route/transaction; do not guess the path — explore) + its test.

- [ ] **Step 1:** RED test: two overlapping publish calls serialize (second waits for first's transaction). If the test DB (PGlite) supports `pg_advisory_xact_lock`, prove serialization behaviorally; if it does not, assert the lock statement executes first inside the transaction (spy on the query sequence) and document why.
- [ ] **Step 2:** Take `SELECT pg_advisory_xact_lock(42)` as the first statement of the existing publish transaction. `42` is a constant documented at the call site as "single publish pipeline — one global lock key". No config, no timeout knobs (YAGNI).
- [ ] **Step 3:** Service tests + root gate. Commit: `feat(content): advisory lock serializes publishes (M3-2)`

### Task M3-3: CMS E8 — audit log screen + content style guide

**Files:**
- Create: audit log screen in `apps/cms` (follow the app's existing screen/route conventions), `docs/content-style-guide.md`.
- Test: screen tests per the cms app's existing pattern (vitest + its established harness).

- [ ] **Step 1:** Explore the existing audit table (Workstream D schema) and cms conventions first; the screen is a filterable table (filter by actor, action, date range) reading via the app's existing DB access layer — clients-never-touch-DB applies to game clients, not the CMS server.
- [ ] **Step 2:** TDD the screen: renders rows, filters narrow results, empty state.
- [ ] **Step 3:** Write `docs/content-style-guide.md` (editor-facing, per master plan §10 E8): tone, all-ages bar, hint-writing rules (a hint never contains the answer's letters as a giveaway), per-category conventions (Movies/Music titles-only, no likenesses). Concrete good/bad examples per rule; no profanity examples (repo rule).
- [ ] **Step 4:** cms tests + root gate. Commit: `feat(cms): audit log screen and content style guide (E8/M3-3)`

### Task M3-4: Web G6 — settings screen

**Files:**
- Create: `apps/web/src/screens/Settings.tsx` + CSS module + test.
- Modify: `apps/web/src/app/services.tsx` (add `settings: SettingsStore` via `KeyValueSettingsStore` + `IdbKeyValue`), `apps/web/src/app/router.tsx` (route `/settings`), Categories screen header (gear/entry link mirroring mobile), the global CSS reduced-motion kill block, `apps/web/src/main.tsx` (seed override on boot like mobile's `_layout`).

**Interfaces:** Consumes frozen `SettingsStore`. Produces: `services.settings` and the `data-reduce-motion` root attribute — M3-6 gates sound on `services.settings.get()`.

- [ ] **Step 1:** Mirror mobile's H6 screen one-for-one in web idioms (F-SET-01..04): sound toggle, haptics row shown as n/a-on-web, reduce-motion override toggle, reset-stats (confirm step) wiping the stats store ONLY — matching mobile exactly; recent-words is untouched (corrected 2026-07-19: an earlier draft said "stats + recent-words", which contradicted F-SET-03, mobile's shipped behavior, and the frozen `KeyValueRecentWordsStore` contract), about/licenses/privacy links. Serialize persists through one queue exactly like mobile's H6 (RMW race).
- [ ] **Step 2:** Reduce-motion override: toggling sets/removes `data-reduce-motion="true"` on `document.documentElement`; extend the existing `prefers-reduced-motion` kill block with the twin selector `:root[data-reduce-motion="true"]` so both arms share one CSS implementation. Boot-seed from persisted settings in `main.tsx` (fire-and-forget with `.catch`, like mobile).
- [ ] **Step 3:** TDD throughout; web tests + root gate; run `pnpm --filter @wordfall/web run size` (budget must hold). Commit: `feat(web): settings screen with reduce-motion override (G6/M3-4)`

### Task M3-5: I1 — analytics transport package

**Files:**
- Modify/Create in `packages/analytics`: `src/transport-posthog.ts`, `src/queue.ts`, `src/install-id.ts`, exports in `src/index.ts`, tests alongside. No app wiring in this task (that is M3-8).

**Interfaces:** Consumes the existing typed event union and the frozen `KeyValue` storage interface (injected). Produces: `createPostHogTransport({ apiKey, host, fetchFn, storage, isOnline })` returning the package's existing `Analytics` interface — M3-8 wires it into both apps.

- [ ] **Step 1:** Explore the package's existing `Analytics` interface/event union first; the transport must implement it exactly.
- [ ] **Step 2:** TDD the offline queue over injected `KeyValue`: events buffer while `isOnline()` is false, flush in order on connectivity, at-least-once with a persisted cursor, cap the buffer (drop-oldest at 500 events, documented).
- [ ] **Step 3:** TDD `install-id.ts`: anonymous uuid (`crypto.randomUUID()`) persisted in `KeyValue`; `reset()` regenerates.
- [ ] **Step 4:** TDD the PostHog transport: POSTs `{api_key, event, distinct_id, properties}` batches to `<host>/capture/` via injected `fetchFn`; when constructed without an apiKey it is the existing no-op. Env names only (`VITE_POSTHOG_KEY`/`VITE_POSTHOG_HOST`, `EXPO_PUBLIC_POSTHOG_KEY`/`EXPO_PUBLIC_POSTHOG_HOST`) — read by the apps in M3-8, never by this package.
- [ ] **Step 5:** Package tests + root gate. Commit: `feat(analytics): posthog transport, offline queue, install id (I1/M3-5)`

### Task M3-6: Web G7+G8 — hint, streak badge, sound (combined)

**Files:**
- Create: `apps/web/src/components/{RevealLetterButton,StreakBadge}.tsx` + CSS modules, `apps/web/src/lib/{hint-announcement,sound}.ts`, `apps/web/public/sounds/*.wav` (copied from `apps/mobile/assets/sounds/`), tests.
- Modify: `apps/web/src/screens/Play.tsx`, result overlay component (streak line), `apps/web/package.json` (howler).

**Interfaces:** Consumes M3-4's `services.settings`; mirrors mobile H7/H8 (`RevealLetterButton`, `StreakBadge`, `hint-announcement`, `sound` in `apps/mobile/src`) — read those files first, they are the reviewed reference implementations.

- [ ] **Step 1 (G7 hint, F-PLAY-07):** Mirror mobile's hint flow exactly: same reveal mechanism through the hooks/game-core API mobile uses, one hint per round, disabled states, announcement "Hint — R revealed" via the web live region (separate module, keeping `announcements.ts` byte-parity untouched), hint-ends-round announces the result not the hint. Deterministic-hint test (rand 0 → alphabetical first candidate) mirrors mobile's.
- [ ] **Step 2 (G7 streak, F-END-04):** StreakBadge on the win overlay from the existing web StatsStore, same copy as mobile (`Streak: N · Best: M` — verify against mobile source), same record-then-read timing mobile's review pinned.
- [ ] **Step 3 (G8 sound):** `SoundManager` over howler, loaded ONLY via dynamic import on first cue (keeps howler out of the entry chunk); cues key/correct/wrong/win/lose mapped to the five copied WAVs; fresh `settings.get()` per call (mobile parity); no cue in render paths.
- [ ] **Step 4:** Web tests, e2e suite still green (`pnpm --filter @wordfall/web e2e` if runnable locally), `run size` (≤300 KB gz entry — howler must appear only in a lazy chunk), root gate. Commit: `feat(web): hint reveal, streak badge, sound cues (G7+G8/M3-6)`

### Task M3-7: E7 — shared word board + CMS preview

**Files:**
- Create: `packages/word-board` (package.json name `@wordfall/word-board`, tsconfig per sibling packages) receiving `WordBoard` + `LetterSlot` + their CSS modules from `apps/web/src/components/`; CMS preview screen in `apps/cms`.
- Modify: web imports of the moved components (Play + tests), `apps/cms` next config (`transpilePackages: ['@wordfall/word-board']`), cms package.json (workspace dep).

**Interfaces:** Package exports `WordBoard`, `LetterSlot` with their existing prop types unchanged. Consumes `startRound` from `@wordfall/game-core` in the preview.

- [ ] **Step 1 (extraction, own commit):** Move the two components + styles verbatim — zero behavior change; only import paths change in web. The existing web test suite passing unmodified (except import paths) IS the proof. Keep animation/pending-registration behavior byte-identical. Commit: `refactor(web): extract word board into @wordfall/word-board (M3-7a)`
- [ ] **Step 2 (preview, F-CMS-06):** CMS screen: pick any word from the editor's current data, run `startRound` with it, render `WordBoard` masked exactly as the game does, with a control to reveal letters one-by-one (simulated guesses) so editors see the play experience. Follow cms auth/layout conventions. TDD per cms patterns. Commit: `feat(cms): in-cms word preview with the real board (E7/M3-7)`
- [ ] **Step 3:** cms + web tests, root gate, web `run size` unchanged.

### Task M3-8: Hygiene batch + analytics wiring

**Files:**
- Modify: `packages/game-hooks/package.json` (devDep react → 19.2.3 exactly; regenerate lockfile), `apps/mobile/src/lib/sound.ts` (+ test) expo-av → expo-audio, `apps/mobile/package.json` (add expo-audio, remove expo-av if nothing else uses it), `packages/config/eslint.cjs` (JSX-aware parser merge in `createAppConfig` so JSXText rules fire — probe-test it), `apps/web/src/app/services.tsx` + `apps/mobile/src/lib/composition.ts` (+ analytics module each) wiring M3-5's transport behind the env-var names with the platform `KeyValue` store and an online signal (web: `navigator.onLine` + events; mobile: simple retry-on-next-flush — no new dependency for connectivity).

- [ ] **Step 1 (react alignment):** Set game-hooks devDep react to exactly `19.2.3`; `pnpm install`; run game-hooks + mobile + web tests. The jest moduleNameMapper in `apps/mobile/jest.config.js` STAYS (belt-and-braces per its own comment — update the comment's version references only if now wrong).
- [ ] **Step 2 (expo-audio):** Port `sound.ts` to expo-audio preserving its exact behavior contract (lazy per-cue load, fresh `settings.get()` per call, promise-per-cue cache); existing sound tests keep passing with the mock swapped. Verify `expo export` still bundles the WAVs.
- [ ] **Step 3 (eslint):** Add the JSX parser merge; prove with a probe (a JSXText violation in a `.tsx` fixture now errors in an app context; remove probe after).
- [ ] **Step 4 (wiring):** Both composition roots construct the PostHog transport only when the env key is present; otherwise the existing no-op stays. No behavioral change to event call sites.
- [ ] **Step 5:** Full root gate + mobile export + web size. Commit: `chore: react alignment, expo-audio, eslint jsx, analytics wiring (M3-8)`

---

## Waves

- **Wave A (parallel):** M3-1 · M3-2 · M3-3
- **Wave B (parallel):** M3-4 · M3-5
- **Wave C:** M3-6 (needs M3-4's settings service)
- **Wave D (parallel):** M3-7 · M3-8 (disjoint files; lockfile conflicts reconciled at merge)
- **Final:** whole-wave review (fable) incl. M3 backlog triage, then push decision.
