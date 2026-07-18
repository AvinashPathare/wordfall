# Wordfall Web App (Workstream G, M2 scope + F2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the playable Vite + React PWA (`apps/web`): splash → category grid → full hangman round with the token-driven look, win/lose overlays, offline via PWA precache + committed seed — the airplane-mode half of the M2 gate.

**Architecture:** Thin views over the frozen C6 hooks (`useCategories`, `useGameRound`, `useContentSync`); one composition root constructs `ApiContentRepository`/stores/analytics and provides them via a single React context. F2's gallows pipeline lands first in `packages/design-tokens` as one canonical `dist/gallows.json`. No state library, no CSS framework — CSS Modules over F1 token custom properties.

**Tech Stack:** Vite (current stable major) + React (align with the repo's React 19) + TypeScript, react-router v7 (library mode), vite-plugin-pwa (generateSW), @fontsource (Fredoka, Inter), canvas-confetti (code-split), vitest + @testing-library/react + jsdom + axe-core, Playwright (e2e, outside root gate), size-limit, Lighthouse CI, svg-path-properties (design-tokens dev-dep).

## Global Constraints

- **Frozen contracts (§3 master plan) are consumed, never modified:** `useCategories(repo)`, `useGameRound(deps, categoryId)` (returns `{ round, livesLeft, hint, hintUsed, guess, useHint, playAgain, abandon }`), `useContentSync(repo, analytics)`, `ApiContentRepository`, `IdbSnapshotStore`, `IdbKeyValue`, `KeyValueRecentWordsStore`, `KeyValueStatsStore`, `parseSnapshot` (via content-client re-export — apps never import `@wordfall/content-schema` directly), `RoundState`/`Cell`/`GuessOutcome` types. Before wiring, implementers READ the actual source file to confirm exact signatures; if a signature differs from this plan, the source wins and the discrepancy is reported.
- **State = the shared hooks only.** No Redux/Zustand/Jotai/etc. Screen-local `useState` for view concerns (e.g. overlay visibility) is fine.
- **Design tokens only:** all colors/fonts/motion values come from `@wordfall/design-tokens` (TS exports or `dist/tokens.css` custom properties). Category hue arrives as payload data and is applied as inline `--category` on the screen root. Never hardcode a hex that exists as a token.
- **Motion:** transform/opacity only; token durations (reveal 180 ms, keypress 90 ms scale 0.92, stroke 500 ms, overlay-delay 550 ms, transitions ≤300 ms); **everything zeroed under `prefers-reduced-motion: reduce`** (global CSS `@media` block + `whenAnimationsSettle` resolving immediately).
- **A11y (§4):** keys expose "Letter A — not yet guessed / correct / wrong"; wrong keys dimmed **and struck-through** (never color-only); board exposes a summary label ("7 letters, 2 words"); guesses/results announced via `aria-live="polite"`; overlay focus-trapped, focus starts on Play again; full physical-keyboard operability; targets ≥44 px. axe-core assertions in every screen-state component test.
- **Wrap rule (F-PLAY-03):** the board wraps **between** word groups only, never inside a group.
- **Budgets:** initial bundle (entry JS + CSS, gzipped) ≤300 KB via size-limit; Lighthouse CI `interactive` ≤2000 ms (default mobile emulation); confetti is code-split from day one.
- **E2E outside the root turbo gate** (own `e2e` script + CI job, like the CMS). The root gate `pnpm turbo lint typecheck test` must stay green after every task (grows to 30/30 with apps/web).
- **The e2e answer seam** (`data-answer` on the play screen) renders ONLY when `import.meta.env.VITE_E2E === '1'`; production builds never set it.
- **No secrets.** `VITE_CONTENT_BASE_URL` is a public read-only base URL, default `''` (same-origin).
- Internal packages are raw TS per ADR 0001 — Vite consumes them natively, no `transpilePackages` equivalent needed.
- Every commit message exactly as written in its task; trailer `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`; commits on `main`.

---

### Task G0: F2 gallows asset pipeline (`packages/design-tokens`)

**Files:**
- Create: `packages/design-tokens/assets/gallows.svg`, `packages/design-tokens/test/gallows.test.ts`
- Modify: `packages/design-tokens/build.ts` (extend the F1 generator), `packages/design-tokens/package.json` (export `./gallows.json`, add dev-dep `svg-path-properties`), `.gitignore` (replace any `git add -f` reliance for `packages/design-tokens/dist` with negation patterns — the parked F1 backlog item)
- Generated + committed: `packages/design-tokens/dist/gallows.json`

**Interfaces:**
- Produces `dist/gallows.json`:
  ```json
  {
    "viewBox": "0 0 200 240",
    "frame": [{ "d": "M 20 230 L 110 230" }, ...],
    "strokes": [{ "id": "head", "d": "...", "length": 87.96 }, ...]
  }
  ```
  `strokes` is ordered exactly: `head`, `torso`, `arm-l`, `arm-r`, `leg-l`, `legs-face`. `length` is the measured path length (2-decimal precision). Consumed by G3b's `GallowsFigure`.

- [ ] **Step 1: Author the SVG source.** `assets/gallows.svg` — frame paths carry `class="frame"`, the six body strokes carry `id`s. Use exactly:

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <path class="frame" d="M 20 230 L 110 230"/>
  <path class="frame" d="M 60 230 L 60 20"/>
  <path class="frame" d="M 60 20 L 140 20"/>
  <path class="frame" d="M 60 50 L 90 20"/>
  <path class="frame" d="M 140 20 L 140 64"/>
  <path id="head" d="M 140 66 a 14 14 0 1 0 0.01 28 a 14 14 0 1 0 -0.01 -28"/>
  <path id="torso" d="M 140 94 L 140 150"/>
  <path id="arm-l" d="M 140 104 L 118 132"/>
  <path id="arm-r" d="M 140 104 L 162 132"/>
  <path id="leg-l" d="M 140 150 L 120 185"/>
  <path id="legs-face" d="M 140 150 L 160 185 M 133 76 l 5 5 M 138 76 l -5 5 M 147 76 l 5 5 M 152 76 l -5 5 M 132 89 q 8 -7 16 0"/>
</svg>
```
(`legs-face` = right leg + X eyes + frown: the losing face appears only when stroke 6 renders — matching §4.)

- [ ] **Step 2: Failing tests** in `test/gallows.test.ts` (vitest, node env): (a) `dist/gallows.json` exists and parses; (b) `strokes.map(s => s.id)` equals exactly `['head','torso','arm-l','arm-r','leg-l','legs-face']`; (c) every `length > 0` and every `d` non-empty; (d) determinism: re-running the generator function over `assets/gallows.svg` yields a deep-equal object to the committed JSON. Run: `pnpm --filter @wordfall/design-tokens test` → FAIL (no gallows.json).
- [ ] **Step 3: Extend `build.ts`.** Parse `assets/gallows.svg` (regex or a tiny parser — the file shape is fixed and owned; no new runtime deps), split `frame` (class) vs `strokes` (id, preserving document order), measure each stroke's total length with `svg-path-properties` (sum across subpaths for `legs-face` — `new svgPathProperties(d).getTotalLength()` handles multi-`M` paths), round to 2 decimals, write `dist/gallows.json` with a stable key order (reuse F1's stableStringify approach). Export the pure builder so the determinism test can call it.
- [ ] **Step 4: Generate, tests green.** `pnpm --filter @wordfall/design-tokens generate` then `test` → PASS. Root gate green.
- [ ] **Step 5: `.gitignore` hygiene.** Add negation so dist outputs are tracked without force-adds, e.g. (adapt to the actual current ignore rules — read `.gitignore` first):

```gitignore
!packages/design-tokens/dist/
!packages/design-tokens/dist/**
```

Verify `git status` shows `dist/gallows.json` as normally tracked and `git add` works without `-f` (existing committed dist files must remain tracked).
- [ ] **Step 6: Commit** — `feat(tokens): gallows asset pipeline with measured stroke lengths (F2)`

---

### Task G1: App shell, composition root, routing, seed, budgets

**Files:**
- Create: `apps/web/` — `package.json`, `vite.config.ts`, `tsconfig.json`, `eslint.config.cjs` (via `@wordfall/config` `createAppConfig`), `index.html`, `src/main.tsx`, `src/app/services.tsx`, `src/app/router.tsx`, `src/app/sync.tsx`, `src/screens/Splash.tsx`, `src/screens/Categories.tsx` (placeholder), `src/screens/Play.tsx` (placeholder), `src/lib/analytics.ts`, `src/lib/returning.ts`, `src/styles/global.css`, `test/` setup + tests below
- Create: `packages/content-client/seed/seed.json`, `packages/content-client/test/seed.test.ts`
- Modify: `.github/workflows/ci.yml` (add `web-budgets` job: build → size-limit → Lighthouse CI), root `package.json` if needed (none expected)

**Interfaces:**
- Produces `ServicesProvider` + `useServices(): { repo: ContentRepository; recent: RecentWordsStore; stats: StatsStore; analytics: Analytics }` — every later task consumes services ONLY through this hook.
- Produces `markRoundCompleted(): Promise<void>` / `hasCompletedRound(): Promise<boolean>` in `src/lib/returning.ts` (key `wordfall:returning` via `IdbKeyValue`).
- Routes: `/` (Splash), `/categories`, `/play/:categoryId` — placeholders render headings so G2/G3a only edit their own screen files.

- [ ] **Step 1: Author + test the seed.** `packages/content-client/seed/seed.json`: `schemaVersion "1.1"`, `contentVersion 1`, `publishedAt "2026-07-18T00:00:00.000Z"`, `config { "maxWrong": 6 }`, 3 categories (order 1–3, `enabled: true`, `locale "en"`): `animals` "Animals" 🦁 `#FFB627` · `food` "Food" 🍕 `#F0587B` · `space` "Space" 🚀 `#A78BFA` (all three hues are pinned-passing ≥4.5:1 on Night). 10 enabled words each, uppercase, charset-safe, with short hints (≤120 chars) and plausible difficulties — Animals: LION TIGER ELEPHANT GIRAFFE ZEBRA PANDA DOLPHIN EAGLE RABBIT MONKEY; Food: PIZZA BURGER PASTA SUSHI TACO PANCAKE MANGO CHEESE NOODLES BISCUIT; Space: PLANET GALAXY COMET ROCKET SATURN METEOR ORBIT STARDUST NEBULA ASTRONAUT. Word ids `<categoryId>-01`…`-10`. Failing test `packages/content-client/test/seed.test.ts`: `parseSnapshot(JSON.parse(readFileSync(...)))` returns non-null; every category has ≥1 enabled word; every word's `categoryId` exists. RED → write seed → GREEN.
- [ ] **Step 2: Scaffold `apps/web`.** Workspace `@wordfall/web`, private. Scripts: `dev`, `build` (`vite build`), `preview`, `lint`, `typecheck` (`tsc --noEmit`), `test` (`vitest run`), `e2e` (added in G5), `size` (`size-limit`). Deps: `react`/`react-dom` (repo's React 19 line), `react-router@^7`, `@wordfall/content-client`, `@wordfall/game-hooks`, `@wordfall/game-core`, `@wordfall/design-tokens`, `@wordfall/analytics`, `@fontsource/fredoka`, `@fontsource/inter`. Dev: `vite`, `@vitejs/plugin-react`, `vite-plugin-pwa` (config added in G5 — plugin installed now so config churn is zero later), `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `axe-core`, `size-limit`, `@size-limit/file`. `vite.config.ts`: react plugin; dev proxy `'/v1' → 'http://localhost:3000'`; vitest config (jsdom, setup file). `tsconfig.json` extends `@wordfall/config` base with `jsx: react-jsx`, DOM libs. Verify `pnpm turbo lint typecheck test` now reports 30/30 (web joins the gate) — placeholder test can be the Step 4 splash test.
- [ ] **Step 3: Composition root.** `src/main.tsx`: import seed JSON (`@wordfall/content-client/seed/seed.json`), validate with `parseSnapshot` (throw loud on null — a broken committed seed must fail fast in dev/CI, it cannot fail silently); READ `packages/content-client/src/api-repository.ts` and construct `ApiContentRepository` with its actual signature (base URL from `import.meta.env.VITE_CONTENT_BASE_URL ?? ''`, global `fetch`, `new IdbSnapshotStore(...)`, validated seed); `IdbKeyValue`-backed `KeyValueRecentWordsStore` + `KeyValueStatsStore`; `NoopAnalytics` from `src/lib/analytics.ts` (implements `Analytics`; `import.meta.env.DEV` → `console.debug` each event, else no-op). Wrap `RouterProvider` in `ServicesProvider`; `src/app/sync.tsx` mounts `useContentSync(repo, analytics)` once at the root (starts during splash — F-SPL-02). `src/styles/global.css`: import `@wordfall/design-tokens/tokens.css`, `@fontsource` weight files (fredoka 500/600/700, inter 400/500/600), body = Night bg / Ink text / Inter, `font-display: swap` (fontsource default), and the global reduced-motion kill block:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }
}
```
- [ ] **Step 4: Splash + returning-player redirect (TDD).** Failing tests (`test/splash.test.tsx`, hook fakes via `ServicesProvider` with stub services + `createMemoryRouter`): (a) first-time player: `/` renders brand + Play button; clicking Play navigates to `/categories`; (b) returning player (`hasCompletedRound` resolves true): landing on `/` PUSHES to `/categories` (history length grows — back returns to splash, F-SPL-03); (c) axe-clean. Implement `Splash.tsx` (Fredoka display title, Gold action button ≥44 px) + `returning.ts`. GREEN.
- [ ] **Step 5: Budgets.** `size-limit` config in `apps/web/package.json`: `[{ "path": ["dist/assets/index-*.js", "dist/assets/index-*.css"], "limit": "300 KB", "gzip": true }]` (entry only — lazy chunks like confetti excluded by pattern). `lighthouserc.json`: `collect` against `vite preview` (staticDistDir or preview URL), `assert` `"interactive": ["error", {"maxNumericValue": 2000}]`, LHCI default mobile emulation. CI job `web-budgets` in `ci.yml`: `pnpm install` → `pnpm --filter @wordfall/web build` → `pnpm --filter @wordfall/web size` → `npx @lhci/cli autorun`. Run build + size locally: PASS well under budget.
- [ ] **Step 6: Root gate green (30/30) + Commit** — `feat(web): app shell, composition root, routing, seed and perf budgets (G1)`

---

### Task G2: Category grid

**Files:**
- Create: `apps/web/src/components/{CategoryTile,SkeletonTile,ErrorState,EmptyState}.tsx` (+ `.module.css`), `apps/web/test/categories.test.tsx`
- Modify: `apps/web/src/screens/Categories.tsx` (replace placeholder)

**Interfaces:**
- Consumes `useCategories(repo)` → `{ state: 'loading'|'error'|'empty'|'ready', categories, retry }` and `useServices()`.
- Produces `CategoryTile { category, onOpen }` — G3a's Play screen is reached via `/play/:categoryId` from here; `ErrorState { message, onRetry }` and `EmptyState` are reused by later tasks if needed.

- [ ] **Step 1: Failing component tests** (fake repo injected through `ServicesProvider`; drive `useCategories` for real — it's the C6 hook over a fake repo): loading → 6 `SkeletonTile`s (aria-busy on the grid); error → `ErrorState` message + Retry button, clicking Retry invokes the hook's `retry` (assert repo.sync re-called); empty → friendly invite copy (EmptyState); ready → one tile per category showing emoji + name, tile style carries `--category: <color>` (assert inline style), click navigates to `/play/animals`; axe-clean in all four states. Run → FAIL.
- [ ] **Step 2: Implement.** Grid CSS: `grid-template-columns: repeat(2, 1fr)` under 600 px, `repeat(auto-fill, minmax(180px, 1fr))` above (2 phones / 3–4 tablet+desktop). Tile: Panel bg, category emoji large, Fredoka name, hue accent border/glow from `var(--category)`, ≥44 px target, visible focus ring. Skeleton: shimmering Panel block (opacity animation, reduced-motion killed globally). Run → PASS.
- [ ] **Step 3: Root gate + Commit** — `feat(web): category grid with loading, error and empty states (G2)`

---

### Task G3a: Gameplay board, keyboard, lives, hint line

**Files:**
- Create: `apps/web/src/components/{WordBoard,LetterSlot,Keyboard,KeyCap,LivesHearts,HintLine}.tsx` (+ `.module.css`), `apps/web/src/lib/physical-keyboard.ts`, `apps/web/test/{word-board,keyboard,lives,play-screen}.test.tsx`
- Modify: `apps/web/src/screens/Play.tsx` (replace placeholder)

**Interfaces:**
- Consumes `useGameRound({ repo, recent, stats, analytics }, categoryId)` — READ `packages/game-hooks/src/use-game-round.ts` first for the exact result shape; `RoundState.words: Cell[][]` (groups), `Cell { char, kind: 'letter'|'punct', revealed }`.
- Produces (G3b/G4 rely on these exact props): `WordBoard { words: Cell[][], boardRef?: Ref }` · `KeyCap { letter, state: 'default'|'correct'|'wrong', onPress }` · `Keyboard { guessed, wrongGuesses, onGuess }` · `LivesHearts { maxWrong, livesLeft }` · `HintLine { hint }` · `usePhysicalKeyboard(onLetter, { enabled })`.

- [ ] **Step 1: Failing tests — WordBoard.** Two-group `Cell[][]` renders two group containers (`data-testid="word-group"`), groups are unbreakable (each group container has the `group` class whose CSS is `display: inline-flex; white-space: nowrap` — assert class), board container allows wrap between groups; punct cells pre-filled and marked `aria-hidden`; revealed letter cells show the char, unrevealed show a mask with an accessible slot label; board has the §4 summary label — for answer "STAR WARS" with R revealed: `aria-label` = `"8 letters, 2 words, R revealed"` (letters count excludes punct; format: `"<n> letters, <m> words[, <X> revealed…]"`).
- [ ] **Step 2: Failing tests — Keyboard/KeyCap.** 26 keys A–Z; tri-state from `guessed`/`wrongGuesses`: default label "Letter A — not yet guessed"; correct → "Letter A — correct" + correct styling; wrong → "Letter A — wrong", `disabled`, dimmed **and** struck (assert a `strike` class AND `text-decoration: line-through` in the module CSS); already-guessed keys disabled (duplicate guess = no-op at the UI layer too); click calls `onGuess('A')`; keys ≥44 px; keypress animation class (90 ms scale 0.92) present on the key element.
- [ ] **Step 3: Failing tests — physical keyboard + Play screen.** `usePhysicalKeyboard`: window keydown 'a' → `onLetter('A')`; ignores repeats (`e.repeat`), modifier combos (ctrl/meta/alt), non-letters; inert when `enabled: false`. Play screen (fake services, real hooks): renders board/keyboard/hearts/hint for a started round; guessing via UI and via keydown both flow to `guess()`; `livesLeft` drives `LivesHearts` (assert N filled of `maxWrong`); unknown `:categoryId` → redirected to `/categories`; unmount mid-round calls `abandon()` (spy via analytics fake receiving `round_end` 'abandoned'); round reaching won/lost calls `markRoundCompleted()`; screen root carries `--category` from the opened category; `data-answer` present only when `import.meta.env.VITE_E2E === '1'` (test both via `vi.stubEnv`); axe-clean.
- [ ] **Step 4: Implement all of the above minimally.** Play layout: hearts + hint top, gallows placeholder slot (G3b), board center, keyboard bottom. Run all tests → PASS.
- [ ] **Step 5: Root gate + Commit** — `feat(web): gameplay board, keyboard and lives (G3a)`

---

### Task G3b: Gallows draw-on, reveal cascade, announcements, reduced-motion sweep

**Files:**
- Create: `apps/web/src/components/GallowsFigure.tsx` (+ `.module.css`), `apps/web/src/lib/announcements.ts`, `apps/web/test/{gallows,announcements,cascade}.test.tsx`
- Modify: `apps/web/src/screens/Play.tsx`, `apps/web/src/components/{WordBoard,LetterSlot}.tsx`

**Interfaces:**
- Consumes `dist/gallows.json` via the `@wordfall/design-tokens/gallows.json` export (G0).
- Produces `GallowsFigure { wrongCount }`; `buildGuessAnnouncement(outcome, letter, state): string` + `buildResultAnnouncement(state): string` (pure, unit-tested).

- [ ] **Step 1: Failing tests — GallowsFigure.** Renders frame paths always; exactly `wrongCount` stroke paths visible (0 → none, 3 → head/torso/arm-l, 6 → all incl. `legs-face`); the NEWEST stroke gets the draw-on animation: `stroke-dasharray`/`stroke-dashoffset` seeded from the JSON's measured `length`, animation duration = stroke token (500 ms), stroke color `var(--category)`; earlier strokes static (fully drawn); face (part of `legs-face`) therefore only at stage 6; svg `role="img"` with a stage label ("3 of 6 wrong guesses").
- [ ] **Step 2: Failing tests — reveal cascade + pulse.** Multi-slot reveal: guessing a letter occurring at N positions sets each revealed slot's `animation-delay` to `index * 40ms` (assert inline style on the pop animation, reveal token 180 ms); "one letter left": when exactly one distinct letter remains unrevealed, board container gains a `pulse` class (transform-only pulse), removed otherwise.
- [ ] **Step 3: Failing tests — announcements.** Pure builders: correct → `"Correct — A appears 2 times"`; wrong → `"Wrong — 3 lives left"`; duplicate → `"Already guessed A"`; won → `"You won! The word was STAR WARS"`; lost → `"Out of lives. The word was STAR WARS"`. Play screen owns ONE `aria-live="polite"` region (`role="status"`) whose text updates per guess and on round end (component test asserts region content after interactions).
- [ ] **Step 4: Implement.** Dash-offset keyframes injected per stroke via CSS custom property (`--stroke-len`); cascade via per-slot `animation-delay`; wire announcements into Play. Reduced-motion sweep: assert (jsdom test with matchMedia mock) the global kill block covers gallows/cascade/pulse — no additional JS branching needed beyond `whenAnimationsSettle` (G4).
- [ ] **Step 5: Root gate + Commit** — `feat(web): gallows draw-on, reveal cascade and a11y announcements (G3b)`

---

### Task G4: Result overlay, settled-animation gating, confetti

**Files:**
- Create: `apps/web/src/components/{ResultOverlay,ConfettiBurst}.tsx` (+ `.module.css`), `apps/web/src/lib/animations.ts`, `apps/web/test/{animations,overlay}.test.tsx`
- Modify: `apps/web/src/screens/Play.tsx`

**Interfaces:**
- Produces `whenAnimationsSettle(el, opts?): Promise<void>` and `ResultOverlay { state: RoundState, onPlayAgain, onCategories }`.

- [ ] **Step 1: Failing tests — `whenAnimationsSettle`.** Signature: `whenAnimationsSettle(el: Element, opts?: { getAnimations?: () => Pick<Animation,'finished'>[] })`. (a) resolves only after all injected fake animations' `finished` promises resolve; (b) resolves immediately with zero animations (jsdom/reduced-motion path — `el.getAnimations` missing → `[]`); (c) a rejected `finished` (animation cancelled) still settles the promise (use `allSettled`). No timeouts anywhere — this is the "animation promise, not a magic timeout" requirement.
- [ ] **Step 2: Failing tests — overlay.** Overlay renders only when `overlayVisible` (Play sets it after `status !== 'playing'` AND `whenAnimationsSettle(boardArea)` resolves — test by injecting a controllable fake settle promise: overlay absent before resolve, present after). `role="dialog"` + `aria-modal`, focus lands on Play again on open, Tab cycles inside (focus trap), Enter activates Play again (primary action), focus returns to Play again after `playAgain()` re-pick. Win variant: headline + lazy `ConfettiBurst` mount (mock `canvas-confetti` module; assert dynamic import used — the static entry chunk must not include it — and burst colors derive from `var(--category)` hue passed as prop, ~1.2 s). Lose variant: full answer shown; MISSED letters (unrevealed at loss) each marked with the `missed` class (Wrong-pink + underline — distinct beyond color) and counted in an accessible summary ("Missed letters: E, R"); gentle shake class on open (transform-only). Buttons: Play again → `playAgain()`; Categories → navigate `/categories`. axe-clean both variants.
- [ ] **Step 3: Implement** (overlay-delay token as the CSS transition duration on the overlay's own fade-in — the ≈550 ms feel — while VISIBILITY gating is purely the settle promise). `ConfettiBurst` = `lazy(() => import('./confetti-impl'))` wrapping `canvas-confetti`. PASS.
- [ ] **Step 4: Root gate + size check** (`pnpm --filter @wordfall/web build && pnpm --filter @wordfall/web size` — confetti must appear as a separate chunk). **Commit** — `feat(web): result overlay with settled-animation gating and confetti (G4)`

---

### Task G5: PWA precache + offline e2e + budget verification

**Files:**
- Create: `apps/web/playwright.config.ts`, `apps/web/e2e/{offline-round.spec.ts,shell.spec.ts}`, `apps/web/public/` manifest icons (icon-192.png, icon-512.png, icon.svg), `apps/web/scripts/make-icons.ts` (one-off Playwright-screenshot generator for the PNGs, committed for reproducibility)
- Modify: `apps/web/vite.config.ts` (VitePWA config), `apps/web/package.json` (`e2e` script), `.github/workflows/ci.yml` (add `web-e2e` job)

**Interfaces:**
- Consumes everything; no downstream consumers. This is the M2-gate airplane-mode rehearsal.

- [ ] **Step 1: VitePWA config.** `registerType: 'autoUpdate'`; `workbox: { globPatterns: ['**/*.{js,css,html,woff2,svg,png,webmanifest}'], navigateFallback: 'index.html', navigateFallbackDenylist: [/^\/v1\//] }`; **no runtime caching entries** — `/v1/content` is never SW-cached (the sync engine owns content). Manifest: `name/short_name "Wordfall"`, `theme_color/background_color "#20132B"`, `display "standalone"`, icons 192/512 (placeholder letterform PNGs generated by `scripts/make-icons.ts`; K1 replaces). Build passes; SW emitted.
- [ ] **Step 2: Playwright harness.** `playwright.config.ts`: `webServer` = `pnpm preview --port 4273` with `pnpm build` (built app — real SW; `VITE_E2E=1` set by the e2e script's build), single chromium project, `workers: 1`. `e2e` script: `VITE_E2E=1 vite build && playwright test`. E2E stays OUT of turbo.
- [ ] **Step 3: Offline round spec (RED as unimplemented, then green).** `offline-round.spec.ts`: (1) visit `/` online once, wait for SW ready (`navigator.serviceWorker.ready`) — precache installs; (2) `context.setOffline(true)`; (3) `page.reload()` — shell loads from SW, app boots from seed; (4) navigate to Categories → open "Animals"; (5) read `data-answer`, guess its distinct letters → win; overlay asserts "You won"; (6) Play again → read new answer, guess 6 letters absent from it → lose; overlay shows the answer with missed letters marked; (7) assert no error UI anywhere despite `/v1/content` being unreachable (sync failed silently — F-SYNC-03). Second spec (`shell.spec.ts`): returning-player flow — complete a round, reload → lands on `/categories`, browser back → splash (F-SPL-03).
- [ ] **Step 4: CI.** `web-e2e` job: install → `playwright install --with-deps chromium` → `pnpm --filter @wordfall/web e2e`. Verify `web-budgets` (G1) still green with the SW + manifest added (size-limit measures the entry, SW excluded by pattern).
- [ ] **Step 5: Full verification.** Root gate 30/30 · `pnpm --filter @wordfall/web e2e` green twice consecutively · size + Lighthouse budgets pass locally. **Commit** — `feat(web): PWA precache and offline round e2e (G5)`

---

## Self-review record

- **Spec coverage:** decisions 1–9 of the design map to tasks (routing/seed/budgets → G1; F2 amendment → G0; grid → G2; gameplay/juice/a11y → G3a+G3b; overlay/settle/confetti → G4; PWA/e2e/answer-seam → G5). F-IDs: F-SPL-02/03 (G1, G5), F-CAT-01..05 (G2), F-PLAY-03..06/08/09 (G3a/G3b), F-END-01..03 (G4), F-SYNC offline behavior (G5).
- **Placeholder scan:** none — every step names files, values, and assertions; the two deliberate READ-the-source steps (ApiContentRepository ctor, useGameRound shape) are verification steps against frozen code, not gaps.
- **Type consistency:** `Cell[][]`/`RoundState` names match §3.1; `useServices` shape consistent across G1→G3a; `whenAnimationsSettle` signature identical in G4 tests and implementation step; gallows JSON shape identical between G0 and G3b.
