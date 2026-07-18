# Wordfall Web App — Design (Workstream G, M2 scope + F2)

Date: 2026-07-18 · Status: approved for planning · Expands: master plan §12 (Workstream G) + §11 F2, per the M2 swimlane. Builds on Workstreams B/C (M1, `97c8246`), D (`302ff5c`), and E (`74d1103`).

## Context

Every layer below the player exists: game core (B), content client + headless hooks (C), the content service (D), and the CMS (E). Workstream G builds the first player-facing surface — the Vite + React PWA — as thin views over the frozen hook contracts. G5's offline round is the airplane-mode half of the M2 gate (the CMS→publish half shipped with E6).

Scope decided with stakeholder (2026-07-18): **F2 + G1–G5** (P0, M2 gate). G6–G8 (settings, hint button/streak UI, sound) stay in M3 with C7, per the master phases table. F3 Storybook, Workstream H, I1 transport, and the staging M2-gate flow (J1) are out of scope.

## Frozen inputs (not revisited)

- §3.1/§3.3 contracts: `RoundState`/`Cell[][]`, `useCategories`, `useGameRound`, `useContentSync`, `ApiContentRepository(baseUrl, fetch, store, seed)`, `IdbSnapshotStore`, `IdbKeyValue`, `KeyValueRecentWordsStore`, `KeyValueStatsStore`, `parseSnapshot` (re-exported from content-client for composition roots).
- §4 design system: F1 tokens (CSS custom properties committed in `packages/design-tokens/dist/tokens.css`), component inventory, juice list, a11y spec. Motion tokens: reveal 180 ms, keypress 90 ms/0.92, stroke 500 ms, overlay-delay 550 ms, transition ≤300 ms — all transform/opacity-only, all zeroed under reduced-motion.
- Master-plan G constraints: state = the shared hooks only (no state library); ≤300 KB gz initial bundle; TTI ≤2.0 s emulated 4G mid-tier; wrap at word-group level only; wrong keys dimmed **and struck** (never color-only); overlay only after the final animation settles.

## Decisions made in this design

1. **Routing: `react-router` v7, library mode.** Three routes — `/` (splash), `/categories`, `/play/:categoryId`. Returning players (≥1 completed round) are *pushed* from `/` to `/categories` (push, not replace, so back reaches the splash — F-SPL-03).
2. **Styling: CSS Modules over F1 token custom properties.** No Tailwind, no runtime CSS-in-JS. Category hue arrives as payload data and is set as `--category` on the screen root (same pattern as the CMS).
3. **PWA: `vite-plugin-pwa` (generateSW), app-shell precache only.** The service worker never caches `/v1/content` — the C4 sync engine + IndexedDB snapshot own content offline-ness; SW caching would fight the ETag semantics.
4. **E2E: seed-only, offline-first.** Playwright runs against the **built** app (`vite preview`, real SW): one online visit installs the SW, then `context.setOffline(true)` and full rounds (win + lose) complete from the committed seed. Strictly stronger than sync-then-offline. E2E stays out of the root turbo gate (own script + CI job, mirroring the CMS).
5. **F2 amendment: one canonical artifact, thin per-app wrappers.** The pipeline emits a single committed `dist/gallows.json` (six named paths + `d` strings + build-time measured lengths + viewBox) rather than generating two component wrappers. The invariant F2 wants — identical path data across platforms — becomes true by construction; each app hand-writes a ~40-line wrapper over the JSON. Path ids (F0 names): `head`, `torso`, `arm-l`, `arm-r`, `leg-l`, `legs-face`. Lengths are measured at build time (`svg-path-properties`, dev-dep) because react-native-svg cannot measure at runtime.
6. **Seed snapshot is authored now.** `@wordfall/content-client` declares the `./seed/seed.json` export but the file does not exist. G1 commits a hand-authored seed (schema 1.1, contentVersion 1, `maxWrong: 6`, 3 categories × ≥10 enabled words, hues that pass the 4.5:1 gate), validated by `parseSnapshot` in a test. K3's content load supersedes it editorially; the file remains the eternal first-launch fallback.
7. **Analytics: local no-op adapter.** `packages/analytics` ships types only; `apps/web` implements a `NoopAnalytics` (dev builds log to console) until I1 wires PostHog.
8. **Returning-player flag lives in the app.** `StatsStore` (frozen) has no global "has played" query; a tiny `IdbKeyValue`-backed flag (`wordfall:returning`) is set when a round reaches won/lost.
9. **E2E answer seam, build-gated.** Win/lose e2e needs the picked word; a `data-answer` attribute renders only when built with `VITE_E2E=1` (the e2e CI job's build flag; production builds never set it). Mirrors the CMS's gated DOM-dump precedent.

## Architecture

`apps/web` (workspace `@wordfall/web`, joins the root turbo gate for lint/typecheck/test):

- `src/main.tsx` — composition root: constructs repo/stores/analytics, reads `VITE_CONTENT_BASE_URL` (dev proxies `/v1/content` to the local CMS; prod is same-origin behind the CDN), validates the imported seed with `parseSnapshot`, renders router inside a single `ServicesProvider`.
- `src/app/` — `services.tsx` (context + `useServices()`), `router.tsx` (three routes), `sync.tsx` (mounts `useContentSync` app-wide).
- `src/screens/` — `Splash.tsx`, `Categories.tsx`, `Play.tsx` — thin renderings of hook state; `Play` calls `abandon()` on unmount mid-round and sets the returning flag on round end.
- `src/components/` — `CategoryTile`, `SkeletonTile`, `ErrorState`, `EmptyState`, `WordBoard`, `LetterSlot`, `Keyboard`/`KeyCap`, `LivesHearts`, `HintLine`, `GallowsFigure` (wrapper over gallows.json), `ResultOverlay`, `ConfettiBurst` (lazy `canvas-confetti`).
- `src/lib/` — `analytics.ts` (NoopAnalytics), `returning.ts`, `animations.ts` (`whenAnimationsSettle(el)`: awaits `el.getAnimations({subtree:true})` `.finished`; resolves immediately under reduced-motion; overlay gating uses this, never a timeout).
- Fonts self-hosted via `@fontsource` subsets (Fredoka 500/600/700, Inter 400/500/600), `font-display: swap`.
- Budgets armed in G1: `size-limit` ≤300 KB gz on the built entry (JS+CSS), Lighthouse CI (TTI ≤2.0 s, emulated 4G/mid-tier) as a CI job; confetti code-split from the start.

## Task breakdown

- **G0 (= F2)** — gallows pipeline in `packages/design-tokens`: hand-rolled `assets/gallows.svg` (six named stroke paths, hand-drawn dash texture), build step extends the F1 generator to emit committed `dist/gallows.json`; tests: exactly six ids in order, all lengths > 0, regeneration is byte-identical (determinism), committed output matches source. Folds the parked F1 `.gitignore` item (negation pattern replaces `git add -f` for dist outputs).
- **G1** — scaffold + composition root + routing + seed + budgets (above). Placeholder screens for `/categories` and `/play/:categoryId` so G2/G3 touch only their own files.
- **G2** — category grid: `useCategories` states → skeletons / error+Retry / friendly empty / tiles (emoji, name, hue → `--category`); 2 columns <600 px, 3–4 above; axe-clean in all four states.
- **G3** — gameplay screen, split for review: **G3a** board + keyboard + lives + hint line + Play-screen wiring (physical keys A–Z ignoring repeats/modifiers, duplicate-guess no-op, invalid category redirect, abandon-on-unmount); **G3b** gallows draw-on + multi-slot reveal cascade (40 ms stagger) + "one letter left" board pulse + `aria-live` announcements + reduced-motion sweep.
- **G4** — `ResultOverlay` + `whenAnimationsSettle` + lazy confetti: appears only after animations settle; win confetti 1.2 s in category hue; lose reveals the word, missed letters distinct beyond color, gentle shake; focus-trapped dialog, focus starts and returns on Play again; Enter = primary action.
- **G5** — PWA (manifest: name Wordfall, theme `#20132B`; placeholder icons 192/512 until K1; precache shell) + Playwright e2e: SW-install visit → offline reload → full win round, full lose round, returning-player redirect + back-to-splash, no error UI with network dead; verify size-limit and Lighthouse budgets pass in CI.

Dependencies: G0 ∥ G1 (disjoint packages) → G2 ∥ G3a (disjoint files) → G3b → G4 → G5.

## Testing strategy

Component tests: Testing Library + jsdom against **hook fakes** (C6 already TDD'd the logic; G tests render states) with axe-core assertions per screen state; `whenAnimationsSettle` unit-tested with mocked `getAnimations`; gallows JSON pinned by tests in design-tokens. Seed validated by `parseSnapshot`. E2E: Playwright against the built preview (real SW), offline rounds via the gated answer seam. Root gate stays unit/integration only.

## Security & privacy

No secrets; `VITE_CONTENT_BASE_URL` is a public read-only endpoint. No analytics transport (types + no-op only) — nothing leaves the device in this workstream. The e2e answer seam is compiled out of production builds (`VITE_E2E` unset ⇒ attribute never renders).

## Milestone tie-in

G5 green = the airplane-mode half of the M2 gate on web. Combined with E6's publish flow, the full M2 gate ("new category via CMS → playable with zero client changes") becomes demonstrable on staging once CP1/CP2 land; J1 scripts it. After G: Workstream H (mobile) per the swimlane.
