# Wordfall Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Scope note:** This program spans five subsystems (game core, content platform, CMS, web client, mobile client). Per plan-writing scope rules, this document is the **master plan**: Workstreams A–C (foundation, game core, content schema/repositories) are specified to full TDD step depth because they define every contract the rest of the system consumes. Workstreams D–K are specified to task depth with exact files, interfaces, schemas, and named test cases; each is expanded into its own sub-plan (same format, saved beside this file as `2026-07-17-wordfall-<workstream>.md`) at the moment its milestone starts, using the contracts frozen here.

**Goal:** Ship Wordfall v1.0 — a polished cross-platform Hangman (iOS, Android, Web) where 100% of playable content is published from a backend CMS and reaches every client in ≤5 minutes with no app-store release, fully playable offline.

**Architecture:** A pnpm/Turborepo monorepo with one pure-TypeScript game core and one `ContentRepository` interface shared by all three clients; presentation is per-platform (React web, React Native mobile) but driven by shared headless hooks so UI renders only from state. The backend is deliberately boring: the CMS (Next.js on Railway, Neon Postgres) materializes each publish into an immutable versioned JSON snapshot served from a CDN-cached endpoint; clients sync it with ETag/If-None-Match and atomically swap a persisted local snapshot, falling back to a build-time-generated seed pack.

**Tech Stack:** TypeScript everywhere · pnpm workspaces + Turborepo · Vitest + fast-check (unit/property) · Zod (schema) · React 18 + Vite + PWA (web) · React Native via Expo + Reanimated 3 + react-native-svg + MMKV (mobile) · Next.js + Auth.js (SSO) + Drizzle ORM on Railway with Neon serverless Postgres for CMS/content service · Cloudflare CDN in front of the Railway origin · Sentry (crashes) · self-hosted PostHog (analytics) · Playwright (web E2E) · Maestro (mobile E2E) · k6 (load) · GitHub Actions + EAS (CI/CD).

## Global Constraints

Copied verbatim from PRD v1.0 (July 2026). Every task's requirements implicitly include these.

- 6 wrong guesses lose; `maxWrong` is read from payload config (default 6).
- v1.0 charset: A–Z, space, hyphen, apostrophe — accents rejected at publish. Word length 2–24.
- Case-insensitive match, uppercase display; spaces render as gaps with whole words never split across wraps; hyphens/apostrophes pre-filled and unguessable (SPIDER-MAN, WALL-E).
- Word picked uniformly at random from the category's enabled words, excluding the last 5 played in that category on this device.
- Publish-to-player latency ≤ 5 minutes, with no client release, ever. If adding or editing a word requires touching client code, the change is rejected.
- Game core: pure TypeScript, zero UI/platform dependencies, ≥ 95% coverage, property test "any valid word is winnable in ≤ 26 guesses".
- Sync on launch and on foreground after ≥ 15 min; failed sync never blocks play or shows a modal; partial/invalid payloads discarded, previous snapshot retained; atomic swap; mid-session updates never disturb an active round.
- Clients reject unknown **major** schema versions and ignore unknown fields within a major.
- Cold start ≤ 2.0 s to interactive (mid-tier Android, web over 4G). Initial web bundle ≤ 300 KB gzipped. Transitions ≤ 300 ms; all animation 60 fps, transform/opacity-only; OS reduced-motion disables it all.
- Payload < 100 KB gzipped at 10×50 scale; CDN + ETag, max-age 300; p95 ≤ 300 ms edge, ≤ 800 ms origin; read public + IP rate-limited; write SSO-only; 99.9% availability.
- WCAG 2.1 AA: contrast ≥ 4.5:1 (CMS-enforced for category hues), targets ≥ 44 px, full web keyboard operability, screen-reader labels + live regions, state never by color alone.
- Crash-free sessions ≥ 99.5%. No secrets in clients; payloads treated as untrusted input — validated, length-capped, rendered as text.
- Privacy: no accounts, no PII, anonymous resettable install ID only; ad-free v1.0; target rating 4+/Everyone; profanity screen + human Publisher review on every word.
- CMS publish blocks: charset, length 2–24, duplicates, profanity (override logged); soft warn: empty hint, pack <10 words (hard block <5). Publishing always requires the Publisher role.
- Non-goals for v1.0 (contractual): multiplayer, user-generated packs, accounts/cloud sync, IAP, native desktop.
- Milestones: M1 Foundation 2 wks · M2 MVP all-P0 4 wks · M3 Beta P1 3 wks · M4 Launch 2 wks (11 wks to submission-ready). M2 gate: new category via CMS → all 3 clients, zero code + airplane-mode round.

---

## 1 · Expert-team decisions (PRD open questions resolved + what we're adding)

These are the calls an experienced game team would make now so nothing blocks M1. Each maps to a PRD open question (OQ) or is an addition.

| # | Decision | Rationale |
|---|----------|-----------|
| D1 (OQ1) | **Neon** (managed serverless Postgres) + **Railway** (hosting for the CMS/content endpoint) + **Cloudflare CDN** in front, with **Auth.js** for SSO and **Drizzle** for migrations. Each publish is an immutable payload row; `/v1/content` serves the latest with ETag + `max-age=300` and the CDN absorbs read traffic. *(Per stakeholder direction 2026-07-18: use Neon and Railway.)* | Read-heavy static payload; managed ops ≈ 0 (matches PRD recommendation). 99.9% read availability comes from CDN caching immutable responses; a Railway/Neon outage only blocks *publishing*, never *playing* — clients keep the persisted snapshot and the CDN keeps serving the cached payload. |
| D2 (OQ2) | **Self-hosted PostHog** (EU-hosted) with anonymous, resettable install ID; Sentry for crashes with PII scrubbing on. | Compliant anonymous mode, no vendor data-sharing to explain in a kids-adjacent privacy review. |
| D3 (OQ3) | **License a casual SFX pack** (~10 cues mapped: key tap, correct pop, wrong stroke, win fanfare, lose sting, UI tick) behind a `SoundManager` interface. | Weeks faster than commissioning; the interface lets us swap in commissioned audio later without touching call sites. |
| D4 (OQ4) | **Ship web as installable PWA at v1.0.** | The service worker is needed for offline-first anyway; the manifest + install prompt is ~1 day incremental. |
| D5 (OQ5) | Launch categories = seed five (Animals, Sports, Movies, Things, Food) + **Countries, Music, Science** = 8 categories × ≥25 words, satisfying the M4 "≥8×25 words loaded" gate. | Countries/Science are hint-friendly and all-ages safe; Music kept titles-only like Movies. |
| D6 (OQ6) | Brand/trademark check on "Wordfall" scheduled as Task K2 at M2 start (PM + Legal). | Per PRD due date. |
| D7 | **Presentation is per-platform; logic is shared.** No react-native-web. Shared: game core, content client, headless React hooks, design tokens, analytics. Per-platform: screens, SVG gallows, animation impls. | The signature 60 fps stroke animation needs platform-native tools (CSS/SVG on web, Reanimated + react-native-svg on mobile). Sharing view-models keeps the PRD's "UI renders only from state" invariant testable once. |
| D8 | **Seed pack is generated, never hand-written**: a build script exports the current published snapshot from the content service into `packages/content-client/seed/seed.json` at client build time. | Guarantees the PRD's "same schema" requirement by construction; the seed can never drift from production schema. |
| D9 | Payload `config` gains two forward-compatible fields now: `minSupportedSchema` ("1.0") and `killSwitch: false`. Clients ignore unknown fields, so shipping them costs nothing; retrofitting them after launch requires a store release — exactly what this product forbids. | Cheap insurance: lets live-ops force-message or disable a broken client population without an app update. |
| D10 | **RNG is injected** everywhere (`rand: () => number` parameter, defaulting to `Math.random`). | Word selection, confetti, and shuffle become deterministic in tests; QA can replay any round. |
| D11 | Team shape: 1 core/platform eng, 1 full-stack (CMS + content service), 1 web eng, 1 mobile eng, 1 product designer, 1 QA (shared PM). Workstreams below are swimlanes for exactly this team. | Matches an 11-week critical path with M2 as the risk gate. |

**Additions beyond the PRD** (each is planned as a real task below): publish canary (synthetic publish→propagation probe on staging, alert >5 min), CI payload-size and web bundle-size budgets as merge blockers, content style guide for editors, Storybook (web) + on-device gallery (mobile) for the component library, deterministic replay fixture format for QA, store-compliance pack (Apple privacy manifest, Play Data Safety form), difficulty auto-suggestion in CMS (word length + distinct-letter count heuristic, editor can override), near-win/loss "juice" microinteractions inventory, and a shareable result card proposed for v1.1 (growth loop à la daily word games — **not** v1.0, non-goals are contractual).

---

## 2 · Monorepo & file structure

Locked in at Task A1. Every later task references these exact paths.

```
wordfall/
├── package.json  pnpm-workspace.yaml  turbo.json  tsconfig.base.json
├── .github/workflows/            ci.yml · mobile-build.yml · deploy-web.yml · deploy-cms.yml · canary.yml
├── docs/
│   ├── superpowers/plans/        this plan + workstream sub-plans
│   ├── content-style-guide.md    editor-facing (Task E8)
│   └── runbook.md                live-ops publish/rollback drill (Task K4)
├── packages/
│   ├── game-core/                pure TS, zero deps        → Workstream B
│   │   └── src/  types.ts · normalize.ts · round.ts · select.ts · index.ts
│   ├── content-schema/           Zod schemas + TS types, shared by clients/CMS/service → C1
│   │   └── src/  schema.ts · fixtures/ (valid.json, malformed/*.json, future-minor.json, future-major.json)
│   ├── content-client/           ContentRepository + sync engine + seed → C2–C5
│   │   └── src/  repository.ts · api-repository.ts · seed-repository.ts · snapshot-store.ts · recent-words.ts
│   │   └── seed/ seed.json (generated, D8)
│   ├── game-hooks/               headless React hooks shared by web+mobile → C6
│   │   └── src/  use-game-round.ts · use-categories.ts · use-content-sync.ts · use-stats.ts
│   ├── design-tokens/            palette/type/motion/spacing as JSON + TS + CSS vars → F1
│   ├── analytics/                typed event contract + PostHog transport + offline queue → I1
│   └── config/                   shared eslint/tsconfig/vitest presets → A1
├── apps/
│   ├── web/                      Vite + React PWA → Workstream G
│   ├── mobile/                   Expo app (iOS + Android) → Workstream H
│   └── cms/                      Next.js admin + publish pipeline (deployed on Railway) → Workstreams D & E
│       └── drizzle/              schema.ts · migrations/ · seed.ts (Neon Postgres)
└── tooling/
    ├── generate-seed.ts          published snapshot → packages/content-client/seed/seed.json (D8)
    ├── payload-budget.ts         fails CI if snapshot > 100 KB gz (addition)
    └── k6/ content-load.js       50× launch traffic gate (J4)
```

**Boundary rules (enforced by eslint `no-restricted-imports` in Task A1):**
- `game-core` imports nothing.
- `content-schema` imports only zod.
- `content-client` imports `content-schema` only.
- `game-hooks` imports `game-core` + `content-client` + `analytics` only — never react-dom/react-native.
- Apps never import `content-schema` directly; content flows only through `ContentRepository`. **No app file may contain a category name, word, hint, or category color literal** — that's the PRD invariant as a lint rule (Task A3).

---

## 3 · Frozen shared contracts

These exact signatures are the interfaces between workstreams. Sub-plans must not rename them.

### 3.1 Game core (`packages/game-core`)

```ts
// types.ts
export type RoundStatus = 'playing' | 'won' | 'lost';
export type GuessOutcome = 'correct' | 'wrong' | 'duplicate' | 'ignored';

export interface Cell {
  char: string;               // uppercase letter, '-' or '\''
  kind: 'letter' | 'punct';   // punct cells are pre-filled and unguessable
  revealed: boolean;
}

export interface RoundState {
  wordId: string;
  answer: string;             // normalized: uppercase, single internal spaces
  words: Cell[][];            // one group per space-separated word — UI wraps at group level, never inside (F-PLAY-03)
  guessed: string[];          // uppercase, guess order
  wrongGuesses: string[];
  maxWrong: number;
  status: RoundStatus;
}

export interface GuessResult { state: RoundState; outcome: GuessOutcome; }
```

```ts
// public API (index.ts)
export function normalizeWord(raw: string): string;                       // throws InvalidWordError on bad charset/length
export function startRound(word: { id: string; text: string }, config?: { maxWrong?: number }): RoundState;
export function guessLetter(state: RoundState, rawLetter: string): GuessResult;
export function remainingLives(state: RoundState): number;
export function revealHintLetter(state: RoundState, rand?: () => number): GuessResult; // F-PLAY-07: reveals one unrevealed letter as a correct guess
export function pickWord(words: ReadonlyArray<{ id: string; text: string; enabled: boolean }>,
                         recentIds: ReadonlyArray<string>, rand?: () => number): { id: string; text: string };
export class InvalidWordError extends Error {}
```

### 3.2 Content schema (`packages/content-schema`)

```ts
export const WORD_TEXT_RE = /^[A-Za-z][A-Za-z '\-]{0,23}$/;   // charset + length 2–24 enforced with .min(2)

export const categorySchema = z.object({
  id: z.string().min(1), name: z.string().min(1).max(40),
  emoji: z.string().min(1), color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  order: z.number().int(), enabled: z.boolean(), locale: z.string().default('en'),
});
export const wordSchema = z.object({
  id: z.string().min(1), categoryId: z.string().min(1),
  text: z.string().min(2).max(24).regex(WORD_TEXT_RE),
  hint: z.string().max(120).default(''),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('easy'),
  enabled: z.boolean(),
});
export const contentSnapshotSchema = z.object({
  schemaVersion: z.string().regex(/^\d+\.\d+$/),
  contentVersion: z.number().int().positive(),
  publishedAt: z.string(),
  config: z.object({ maxWrong: z.number().int().min(1).max(10).default(6) }).passthrough(), // D9 fields ride in passthrough
  categories: z.array(categorySchema),
  words: z.array(wordSchema),
});
export type ContentSnapshot = z.infer<typeof contentSnapshotSchema>;

// Returns the snapshot, or null when it must be rejected (unknown major, invalid shape).
export function parseSnapshot(data: unknown): ContentSnapshot | null;      // accepts major 1, any minor; strips unknown fields
```

### 3.3 Content repository (`packages/content-client`)

```ts
export type SyncResult =
  | { result: 'updated'; fromVersion: number; toVersion: number; latencyMs: number }
  | { result: 'not-modified'; latencyMs: number }
  | { result: 'failed'; reason: 'network' | 'schema' | 'http'; latencyMs: number };

export interface ContentRepository {
  getSnapshot(): Promise<ContentSnapshot>;        // never rejects: persisted → seed
  getCategories(): Promise<Category[]>;           // enabled only, sorted by order, zero-word categories filtered (F-CAT-02/04)
  getWords(categoryId: string): Promise<Word[]>;  // enabled only
  sync(): Promise<SyncResult>;                    // never rejects, never blocks play (F-SYNC-03)
}

export interface SnapshotStore {                  // impls: IdbSnapshotStore (web), MmkvSnapshotStore (mobile), MemorySnapshotStore (tests)
  read(): Promise<{ etag: string; snapshot: ContentSnapshot } | null>;
  write(etag: string, snapshot: ContentSnapshot): Promise<void>;  // single-key JSON write = atomic swap (F-SYNC-04)
}

export interface RecentWordsStore {               // last-5 exclusion persistence (F-PLAY-01)
  get(categoryId: string): Promise<string[]>;
  push(categoryId: string, wordId: string): Promise<void>;  // keeps at most 5, oldest evicted
}
```

### 3.4 Analytics events (`packages/analytics`) — exactly the PRD table

```ts
export type AnalyticsEvent =
  | { name: 'app_open'; platform: 'ios' | 'android' | 'web'; contentVersion: number; coldStartMs: number }
  | { name: 'content_sync'; result: '200' | '304' | 'fail'; latencyMs: number; fromVersion: number; toVersion: number }
  | { name: 'category_open'; categoryId: string }
  | { name: 'round_start'; categoryId: string; wordId: string; difficulty: 'easy' | 'medium' | 'hard' }
  | { name: 'round_end'; result: 'won' | 'lost' | 'abandoned'; wrongCount: number; durationMs: number; hintUsed: boolean }
  | { name: 'hint_used'; categoryId: string; wordId: string; revealedAtWrongCount: number }
  | { name: 'content_integrity'; issue: 'emptyCategory' | 'schemaReject'; contentVersion: number }
  | { name: 'error'; domain: string; code: string };   // never stack PII

export interface Analytics { track(e: AnalyticsEvent): void; reset(): void /* new install ID */ }
```

### 3.5 Content service HTTP contract

- `GET /v1/content` with `If-None-Match: <etag>` → `200` + snapshot JSON (with `ETag`, `Cache-Control: public, max-age=300`) | `304`. HTTPS only, public read, IP rate-limited at the CDN. ETag = `"v<contentVersion>-<sha256[0..8] of body>"`.
- Storage layout: one immutable row per publish in `publishes(content_version, payload jsonb, payload_sha)`; `/v1/content` is a route handler serving the latest row's payload, cached by Cloudflare (`max-age=300`) and purged on publish. Rollback (F-CMS-07) = re-materialize version `K`'s payload as a *new* version `N+1` (never a pointer rewind, so client caches converge forward).

---

## 4 · Design system & UX plan (Workstream F summary — the "attract people" layer)

The designer starts this in week 0; tokens land as code in M1 so no screen is ever built with hardcoded style.

**Tokens (`packages/design-tokens`, exact PRD values):** Night `#20132B` · Panel `#2E1D3D` · Ink `#F4ECFF` · Gold action `#FFB627` · Correct `#4ADE80` · Wrong `#F0587B`. Category hues arrive **as data** in the payload — the token package holds only the fixed chrome. Type: Fredoka 500/600/700 (display, letters, keys), Inter 400/500/600 (body). Motion tokens: `reveal 180ms pop`, `keypress 90ms scale-0.92`, `stroke 500ms draw-on`, `overlay-delay 550ms`, `transition ≤300ms`, all transform/opacity-only, all zeroed under reduced-motion.

**Component inventory** (built twice — web + RN — from one spec each, verified against the same story states): `CategoryTile` · `SkeletonTile` · `ErrorState` (message + Retry) · `EmptyState` (friendly invite copy) · `WordBoard` (renders `Cell[][]`, wraps only between groups) · `LetterSlot` · `Keyboard`/`KeyCap` (tri-state: default/correct/wrong+disabled — wrong keys dimmed **and struck**, never color-only) · `LivesHearts` (6, loss wobble) · `GallowsFigure` (six named strokes: head, torso, left-arm, right-arm, left-leg, legs+face; dash-offset draw-on in category color; losing face only at stage 6) · `HintLine` · `RevealLetterButton` (P1) · `ResultOverlay` (win: category-hue confetti; lose: full word with missed letters visually distinct) · `ConfettiBurst` (code-split on web) · `StreakBadge` (P1).

**The juice list** (what makes it feel premium — each is a line item in G/H tasks, all reduced-motion aware): key press spring-back; correct-letter pop with 1.15 overshoot; simultaneous multi-slot reveal cascade (40 ms stagger); heart wobble + haptic tick on wrong guess (mobile); gallows stroke draws with a hand-drawn dash texture; "one letter left" subtle board pulse; win confetti burst 1.2 s in category hue; lose reveals missing letters in Wrong-pink with a gentle shake, never a harsh buzz.

**Accessibility spec (per component, tested in J3):** every key exposes "Letter A — not yet guessed / correct / wrong"; masked word announced as "7 letters, 2 words, R revealed at positions…"; guesses and round results announced via `aria-live="polite"`; overlay focus-trapped with focus returned to Play again; web fully physical-keyboard operable (A–Z guess, Enter = primary action, visible focus rings); targets ≥ 44 px; contrast ≥ 4.5:1 with category hues CMS-enforced.

**Design artifacts (F0, designer, weeks 0–2):** Figma library (foundations from the token JSON, all components with variants incl. loading/empty/error, the four surfaces + settings at 320 px / phone / tablet / desktop), the six-stage gallows SVG master with named stroke paths and export pipeline to both platforms, and motion prototypes for the three signature moments (stroke draw, reveal cascade, win). Loading/empty/error are **designed states on every data-driven screen — never fallthroughs** (F-CAT-03).

---

## 5 · Phases, swimlanes & gates

| Wk | Milestone | A Platform | B Core | C Content client | D Service | E CMS | F Design | G Web | H Mobile | I/J/K |
|----|-----------|-----------|--------|------------------|-----------|-------|----------|-------|----------|-------|
| 0–2 | **M1 Foundation** | A1–A3 | B1–B7 | C1–C3 | D1–D2 staging | E1 schema | F0–F1 tokens | G1 shell | H1 shell | I1 events pkg |
| 2–6 | **M2 MVP (all P0)** | CI gates | B8 property | C4–C6 | D3 publish pipe | E2–E6 CRUD→publish | F2 gallows/motion | G2–G5 | H2–H5 | J1 contract tests |
| 6–9 | **M3 Beta (P1)** | | hint reveal B9 | stats store C7 | canary D4 | E7 preview, E8 guide | polish pass | G6–G8 P1 | H6–H8 P1 | I2 dashboards · J2 E2E · J3 a11y |
| 9–11 | **M4 Launch** | | | | load-hardening | content load 8×25 | store assets | PWA polish | store builds | J4 load · K1–K5 gates |

**Hard gates (from PRD, verified before the milestone closes):**
- **M2 gate (the product thesis):** create a brand-new category + 20 words in the CMS on staging → publish → it appears and is playable on iOS, Android and Web builds **with zero client code changes**; then complete a full round in airplane mode. Scripted as Maestro/Playwright flows in J1 so it runs on every release branch thereafter.
- **M3 gate:** crash-free ≥ 99.5% in beta cohort · cold start ≤ 2.0 s on the reference mid-tier Android · a11y audit pass (VoiceOver/TalkBack/NVDA).
- **M4 gates:** QA matrix sign-off (2 iOS + 3 Android tiers + 4 browsers + 320 px web) · legal privacy + trademark review · k6 at 50× launch traffic · live-ops drill publish → ≤5 min → rollback on production infra · ≥8 categories × 25 words loaded.

---

## 6 · Workstream A — Repo & platform foundation (M1)

### Task A0: Bootstrap repository

**Files:** Create: `/Users/avinash/Desktop/Wordpass/wordfall/` (git init), `.gitignore`, `README.md`, this plan moved to `docs/superpowers/plans/`.

- [ ] **Step 1:** `git init wordfall && cd wordfall`; commit an empty `.gitignore` (node_modules, dist, .turbo, .expo, coverage, .env*) and `README.md` containing the one-line product thesis: "Content is config, not code."
- [ ] **Step 2:** Commit: `chore: bootstrap wordfall repository`

### Task A1: Monorepo scaffold with strict boundaries

**Files:** Create: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `packages/config/{eslint.cjs,tsconfig.json,vitest-preset.ts}`, empty package stubs for every package in §2 (each with `package.json`, `src/index.ts`, `vitest.config.ts`).

**Interfaces:** Produces: workspace names `@wordfall/game-core`, `@wordfall/content-schema`, `@wordfall/content-client`, `@wordfall/game-hooks`, `@wordfall/design-tokens`, `@wordfall/analytics` consumed by every later task.

- [ ] **Step 1:** Scaffold pnpm workspace (`packages/*`, `apps/*`, `tooling`), Turborepo tasks `build`, `test`, `lint`, `typecheck` with dependency graph.
- [ ] **Step 2:** `tsconfig.base.json`: `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`.
- [ ] **Step 3:** Eslint `no-restricted-imports` rules encoding the §2 boundary rules (e.g. `game-core` may not import anything; apps may not import `@wordfall/content-schema`).
- [ ] **Step 4:** Verify: `pnpm turbo run typecheck lint` passes on empty stubs. Commit: `chore: monorepo scaffold with boundary lint rules`

### Task A2: CI pipeline

**Files:** Create: `.github/workflows/ci.yml`.

- [ ] **Step 1:** On PR: install → `turbo run lint typecheck test build` with remote caching; coverage gate step fails if `packages/game-core` line coverage < 95% (`vitest run --coverage` + threshold in `vitest.config.ts`).
- [ ] **Step 2:** Add budget jobs (initially no-op, armed in G/D tasks): `tooling/payload-budget.ts` (snapshot ≤ 100 KB gz) and `size-limit` for web (≤ 300 KB gz initial).
- [ ] **Step 3:** Verify a PR runs green; commit `ci: pipeline with coverage and size budget gates`.

### Task A3: The PRD invariant as a lint rule

**Files:** Create: `packages/config/rules/no-content-literals.cjs`, Test: `packages/config/rules/no-content-literals.test.cjs`.

**Interfaces:** Produces: custom eslint rule applied to `apps/**` that fails on string literals matching any category name/color from fixtures, and on hex colors outside the design-token set.

- [ ] **Step 1:** Write failing rule tests: `"Animals"` in an app file → error; same string in `packages/content-schema/fixtures` → ok; `#A78BFA` in an app component → error.
- [ ] **Step 2:** Implement rule; wire into app eslint configs. Run: `pnpm turbo run lint` → pass. Commit: `feat: lint rule enforcing content-is-config invariant`.

---

## 7 · Workstream B — Game core (M1, full TDD depth)

The contract everything else consumes; the PRD's prototype edge cases become this permanent suite. All files in `packages/game-core/src`, tests in `packages/game-core/test`. Every function pure & immutable; no `Date`, no `Math.random` except as injected default.

### Task B1: `normalizeWord`

**Files:** Create: `src/types.ts`, `src/normalize.ts` · Test: `test/normalize.test.ts`
**Interfaces:** Produces `normalizeWord(raw: string): string` and `InvalidWordError` (§3.1) — consumed by B2, C1 validation mirrors its rules.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { normalizeWord, InvalidWordError } from '../src/normalize';

describe('normalizeWord', () => {
  it('uppercases and trims', () => expect(normalizeWord('  star wars ')).toBe('STAR WARS'));
  it('collapses internal whitespace', () => expect(normalizeWord('star   wars')).toBe('STAR WARS'));
  it('keeps hyphen and apostrophe', () => {
    expect(normalizeWord('Spider-Man')).toBe('SPIDER-MAN');
    expect(normalizeWord("don't")).toBe("DON'T");
  });
  it('rejects accents (v1.0 charset)', () => expect(() => normalizeWord('CAFÉ')).toThrow(InvalidWordError));
  it('rejects digits and symbols', () => expect(() => normalizeWord('R2D2')).toThrow(InvalidWordError));
  it('rejects length <2 and >24', () => {
    expect(() => normalizeWord('A')).toThrow(InvalidWordError);
    expect(() => normalizeWord('A'.repeat(25))).toThrow(InvalidWordError);
  });
});
```

- [ ] **Step 2:** Run `pnpm --filter @wordfall/game-core test` → FAIL (module not found).
- [ ] **Step 3: Implement**

```ts
export class InvalidWordError extends Error {}

export function normalizeWord(raw: string): string {
  const s = raw.trim().replace(/\s+/g, ' ').toUpperCase();
  if (s.length < 2 || s.length > 24 || !/^[A-Z][A-Z '\-]*$/.test(s)) {
    throw new InvalidWordError(`invalid word: ${raw}`);
  }
  return s;
}
```

- [ ] **Step 4:** Tests pass. Commit: `feat(core): word normalization with v1.0 charset rules`

### Task B2: `startRound` — masking & cell groups

**Files:** Create: `src/round.ts` · Test: `test/round.test.ts`
**Interfaces:** Consumes B1. Produces `startRound` returning `RoundState` (§3.1).

- [ ] **Step 1: Failing tests** — the PRD's named edge cases, permanently:

```ts
it('STAR WARS → two cell groups, letters hidden', () => {
  const r = startRound({ id: 'movies-007', text: 'STAR WARS' });
  expect(r.words).toHaveLength(2);
  expect(r.words[0]!.map(c => c.char).join('')).toBe('STAR');
  expect(r.words.flat().every(c => c.kind === 'letter' && !c.revealed)).toBe(true);
});
it('SPIDER-MAN → one group, hyphen pre-filled punct', () => {
  const r = startRound({ id: 'w', text: 'SPIDER-MAN' });
  expect(r.words).toHaveLength(1);
  const hyphen = r.words[0]![6]!;
  expect(hyphen).toEqual({ char: '-', kind: 'punct', revealed: true });
});
it("WALL-E and apostrophes pre-fill as punct", () => {
  const r = startRound({ id: 'w', text: "WALL-E" });
  expect(r.words[0]!.filter(c => c.kind === 'punct')).toHaveLength(1);
});
it('is case-insensitive on input', () => {
  expect(startRound({ id: 'w', text: 'wall-e' }).answer).toBe('WALL-E');
});
it('defaults maxWrong to 6, accepts payload override', () => {
  expect(startRound({ id: 'w', text: 'CAT' }).maxWrong).toBe(6);
  expect(startRound({ id: 'w', text: 'CAT' }, { maxWrong: 8 }).maxWrong).toBe(8);
});
```

- [ ] **Step 2:** Run → FAIL. **Step 3: Implement**

```ts
import { normalizeWord } from './normalize';
import type { RoundState, Cell } from './types';

export function startRound(word: { id: string; text: string }, config?: { maxWrong?: number }): RoundState {
  const answer = normalizeWord(word.text);
  const words: Cell[][] = answer.split(' ').map(group =>
    [...group].map(ch => /[A-Z]/.test(ch)
      ? { char: ch, kind: 'letter', revealed: false }
      : { char: ch, kind: 'punct', revealed: true }),
  );
  return { wordId: word.id, answer, words, guessed: [], wrongGuesses: [],
           maxWrong: config?.maxWrong ?? 6, status: 'playing' };
}
```

- [ ] **Step 4:** Pass → Commit: `feat(core): round construction with multi-word and punct masking`

### Task B3: `guessLetter` — correct path & win

**Files:** Modify: `src/round.ts` · Test: `test/guess.test.ts`
**Interfaces:** Produces `guessLetter(state, rawLetter): GuessResult` (§3.1) — consumed by B4–B9, C6, all clients.

- [ ] **Step 1: Failing tests**

```ts
it('reveals every occurrence, case-insensitive', () => {
  let s = startRound({ id: 'w', text: 'BANANA' });
  const { state, outcome } = guessLetter(s, 'a');
  expect(outcome).toBe('correct');
  expect(state.words[0]!.filter(c => c.revealed)).toHaveLength(3);
  expect(state.wrongGuesses).toHaveLength(0);
});
it('wins when all letter cells revealed — punct never required', () => {
  let s = startRound({ id: 'w', text: 'WALL-E' });
  for (const l of ['W', 'A', 'L', 'E']) s = guessLetter(s, l).state;
  expect(s.status).toBe('won');
});
it('does not mutate the input state', () => {
  const s = startRound({ id: 'w', text: 'CAT' });
  guessLetter(s, 'C');
  expect(s.guessed).toHaveLength(0);
});
```

- [ ] **Step 2:** FAIL. **Step 3: Implement** (immutable update: map groups, add to `guessed`, compute `status: 'won'` when every `kind==='letter'` cell revealed). **Step 4:** Pass. Commit: `feat(core): correct guesses and win detection`

### Task B4: `guessLetter` — wrong path, exact-6-miss loss, duplicates, ignores

**Files:** Modify: `src/round.ts` · Test: extend `test/guess.test.ts`

- [ ] **Step 1: Failing tests**

```ts
it('exact-6-miss loss (the prototype regression case)', () => {
  let s = startRound({ id: 'w', text: 'CAT' });
  for (const l of ['B', 'D', 'E', 'F', 'G']) s = guessLetter(s, l).state;
  expect(s.status).toBe('playing');           // 5 wrong: still alive
  s = guessLetter(s, 'H').state;
  expect(s.status).toBe('lost');              // 6th wrong: dead, not before
  expect(s.wrongGuesses).toHaveLength(6);
});
it('duplicate guesses silently ignored, no penalty (F-PLAY-04)', () => {
  let s = guessLetter(startRound({ id: 'w', text: 'CAT' }), 'Z').state;
  const r = guessLetter(s, 'z');
  expect(r.outcome).toBe('duplicate');
  expect(r.state).toBe(s);                    // same reference: nothing changed
});
it('guesses after round over are ignored', () => { /* drive to lost, expect outcome 'ignored' and identical state */ });
it('non A–Z input ignored', () => expect(guessLetter(startRound({ id: 'w', text: 'CAT' }), '3').outcome).toBe('ignored'));
```

- [ ] **Step 2–4:** FAIL → implement wrong/duplicate/ignored branches + `remainingLives(state) = maxWrong - wrongGuesses.length` → pass → Commit: `feat(core): loss at exactly maxWrong, duplicate and invalid handling`

### Task B5: `pickWord` — uniform selection with last-5 exclusion

**Files:** Create: `src/select.ts` · Test: `test/select.test.ts`
**Interfaces:** Produces `pickWord(words, recentIds, rand?)` (§3.1) — consumed by C6.

- [ ] **Step 1: Failing tests**

```ts
const words = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, text: 'WORD', enabled: true }));

it('never returns a disabled word', () => {
  const pool = [...words(3), { id: 'off', text: 'WORD', enabled: false }];
  for (let i = 0; i < 50; i++) expect(pickWord(pool, [], () => i / 50).id).not.toBe('off');
});
it('excludes the last 5 played', () => {
  const recent = ['w0', 'w1', 'w2', 'w3', 'w4'];
  for (let i = 0; i < 50; i++) expect(recent).not.toContain(pickWord(words(10), recent, () => i / 50).id);
});
it('small packs never starve: with n enabled words, excludes only last min(5, n-1)', () => {
  expect(() => pickWord(words(3), ['w0', 'w1', 'w2', 'w3', 'w4'], () => 0)).not.toThrow();
});
it('is uniform over the eligible pool (chi-squared-ish sanity)', () => { /* 10k picks with seeded LCG rand, assert each of 5 eligible ids gets 1800–2200 */ });
it('throws on zero enabled words — callers must pre-filter (F-CAT-04 hides those categories)', () => {
  expect(() => pickWord([], [], () => 0)).toThrow();
});
```

- [ ] **Step 2–4:** FAIL → implement (filter enabled; drop recent ids, trimming the exclusion window to `min(5, enabled-1)` most recent so a small pack always has ≥1 candidate; index by `Math.floor(rand() * pool.length)`) → pass → Commit: `feat(core): uniform word selection with bounded last-5 exclusion`

### Task B6: `revealHintLetter` (P1 mechanics live in core so all platforms match)

**Files:** Modify: `src/round.ts` · Test: `test/hint.test.ts`

- [ ] **Step 1: Failing tests** — reveals exactly one currently-unrevealed letter chosen via injected `rand`, applied as a normal correct guess (`guessed` gains the letter, no life lost); on a round with one letter left it wins the round; ignored when round over.
- [ ] **Step 2–4:** FAIL → implement by collecting distinct unrevealed letters, picking one with `rand`, delegating to `guessLetter` → pass → Commit: `feat(core): free reveal-a-letter hint`

### Task B7: Coverage gate

- [ ] **Step 1:** `vitest.config.ts` thresholds: `lines/branches/functions/statements: 95`. Run `pnpm --filter @wordfall/game-core test -- --coverage` → PASS ≥95%. Commit: `test(core): enforce 95% coverage threshold`

### Task B8: Property test — winnability (PRD reliability bar)

**Files:** Create: `test/winnable.property.test.ts` (adds dev-dep `fast-check`)

- [ ] **Step 1: Write the property**

```ts
import fc from 'fast-check';
const letters = fc.stringOf(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')), { minLength: 2, maxLength: 24 });

it('any valid word is winnable in ≤ 26 guesses', () => {
  fc.assert(fc.property(letters, fc.gen(), (text, g) => {
    let s = startRound({ id: 'p', text });
    const alphabet = g(fc.shuffledSubarray, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''), { minLength: 26, maxLength: 26 });
    let guesses = 0;
    for (const l of alphabet) {
      if (s.status !== 'playing') break;
      s = guessLetter(s, l).state; guesses++;
    }
    // With maxWrong ≥ 26-distinct-letters this must always end; with default 6 it must *terminate* — never hang, never exceed 26.
    expect(guesses).toBeLessThanOrEqual(26);
    expect(s.status === 'won' || s.status === 'lost').toBe(true);
  }));
});
it('guessing only the answer’s own letters always wins with zero wrong', () => {
  fc.assert(fc.property(letters, fc.gen(), (text, g) => {
    let s = startRound({ id: 'p', text });
    for (const l of g(fc.shuffledSubarray, [...new Set(text.split(''))], {})) s = guessLetter(s, l).state;
    expect(s.status).toBe('won');
    expect(s.wrongGuesses).toHaveLength(0);
  }));
});
```

- [ ] **Step 2:** Run → PASS (or fix core). Commit: `test(core): property-based winnability guarantee`

### Task B9: Round analytics derivation helper

**Files:** Create: `src/summary.ts` · Test: `test/summary.test.ts`
**Interfaces:** Produces `roundSummary(state, { startedAt, endedAt, hintUsed }): { result; wrongCount; durationMs; hintUsed }` matching the `round_end` event shape — consumed by C6/I1 so all three clients report identically.

- [ ] Steps: failing test (won/lost/abandoned mapping — a `'playing'` state summarizes as `'abandoned'`, F-PLAY-08) → implement → pass → Commit: `feat(core): round summary for analytics parity`

---

## 8 · Workstream C — Content schema, repositories & hooks (M1–M2, full TDD depth)

### Task C1: Snapshot schema + version policy

**Files:** Create: `packages/content-schema/src/schema.ts`, fixtures under `packages/content-schema/fixtures/` · Test: `test/schema.test.ts`
**Interfaces:** Produces §3.2 exactly. Fixtures produced here are the *contract suite* reused by CMS (E) and clients (G/H) — `valid.json` (the PRD sample payload, 5 categories incl. `movies-007` STAR WARS), `malformed/missing-fields.json`, `malformed/truncated.json` (invalid JSON text file), `future-minor.json` (`"1.7"` + unknown fields), `future-major.json` (`"2.0"`).

- [ ] **Step 1: Failing tests**

```ts
it('parses the PRD sample payload', () => expect(parseSnapshot(valid)).not.toBeNull());
it('accepts future minor versions and strips unknown fields', () => {
  const s = parseSnapshot(futureMinor);
  expect(s).not.toBeNull();
  expect((s as any).categories[0].newFancyField).toBeUndefined();
});
it('rejects unknown major versions', () => expect(parseSnapshot(futureMajor)).toBeNull());
it('rejects missing required fields', () => expect(parseSnapshot(missingFields)).toBeNull());
it('rejects words violating charset/length', () => { /* text: "CAFÉ", text: "A" → null */ });
```

- [ ] **Step 2–4:** FAIL → implement `parseSnapshot` (safeParse; then `major === 1` check on `schemaVersion`) → pass → Commit: `feat(schema): content snapshot contract with major-version rejection`

### Task C2: `SnapshotStore` implementations

**Files:** Create: `src/snapshot-store.ts` (interface + `MemorySnapshotStore`), `src/idb-snapshot-store.ts` (idb-keyval), `src/mmkv-snapshot-store.ts` · Test: `test/snapshot-store.test.ts` (memory + fake-idb)

- [ ] Steps: failing round-trip tests (write→read returns identical snapshot+etag; read on empty → null; a second write fully replaces the first — single-key JSON write is the atomic swap) → implement → pass → Commit: `feat(content): persisted snapshot stores (web idb, mobile mmkv, memory)`

### Task C3: `SeedContentRepository` + seed generation

**Files:** Create: `src/seed-repository.ts`, `tooling/generate-seed.ts` · Test: `test/seed-repository.test.ts`
**Interfaces:** Consumes C1. Produces a `ContentRepository` whose `sync()` always returns `{ result: 'failed', reason: 'network' }` and whose reads serve the bundled `seed/seed.json`.

- [ ] Steps: failing tests (`getCategories` returns enabled-only sorted by `order`; a category whose words are all disabled is filtered out; seed validates against `parseSnapshot`) → implement → `generate-seed.ts` fetches `/v1/content` at build time, runs `parseSnapshot`, fails the build on `null`, writes `seed/seed.json` (D8) → pass → Commit: `feat(content): seed repository and build-time seed generation`

### Task C4: `ApiContentRepository` — the sync engine (the heart of F-SYNC)

**Files:** Create: `src/api-repository.ts` · Test: `test/api-repository.test.ts` (injected fake `fetch` + `MemorySnapshotStore`)
**Interfaces:** Consumes C1–C3. Produces the production `ContentRepository` (§3.3): constructor `(baseUrl, fetchFn, store, seed)`.

- [ ] **Step 1: Failing tests — one per PRD sync flow (this is the PRD "Integration" test row, made unit-fast):**

```ts
it('200 → validates, persists atomically, returns updated with versions', async () => { /* fake fetch 200 v43; expect store.write called once with parsed snapshot; result {result:'updated', fromVersion:42, toVersion:43} */ });
it('304 → keeps persisted snapshot, result not-modified', async () => {});
it('schema-invalid 200 → discarded, previous snapshot retained, result failed/schema', async () => { /* getSnapshot() still returns v42 */ });
it('truncated body / network throw → failed/network, never rejects', async () => {});
it('http 500 → failed/http, never rejects', async () => {});
it('reads fall back: persisted → seed (first-ever offline launch)', async () => { /* empty store, fetch throws → getCategories serves seed (F-SYNC-02) */ });
it('mid-sync reads still serve the old snapshot (atomicity)', async () => { /* resolve fetch after read; no torn state */ });
it('sends If-None-Match with the stored etag', async () => {});
```

- [ ] **Step 2–4:** FAIL → implement (in-memory current snapshot loaded lazily store→seed; `sync()` swaps memory + store only after `parseSnapshot` succeeds; every failure path returns a `SyncResult`, never throws) → pass → Commit: `feat(content): api repository with etag sync, atomic swap, seed fallback`

### Task C5: `RecentWordsStore` + local stats store

**Files:** Create: `src/recent-words.ts`, `src/stats-store.ts` · Test: `test/recent-words.test.ts`, `test/stats-store.test.ts`
**Interfaces:** Produces §3.3 `RecentWordsStore` (push evicts beyond 5) and `StatsStore { get(categoryId): {played, won, streak, bestStreak}; record(categoryId, won: boolean); resetAll() }` (F-SET-02/03) over a `KeyValue` port implemented by idb/MMKV.

- [ ] Steps: failing tests (eviction at 5; streak increments on win, zeroes on loss, bestStreak high-water; resetAll clears) → implement → pass → Commit: `feat(content): recent-word exclusion and local stats persistence`

### Task C6: Headless hooks (`packages/game-hooks`)

**Files:** Create: `src/use-categories.ts`, `src/use-game-round.ts`, `src/use-content-sync.ts` · Test: `test/*.test.tsx` with `@testing-library/react` (jsdom — hooks are DOM-free but need a React renderer)
**Interfaces:** Consumes B*, C*. Produces the exact view-model both apps render:

```ts
export function useCategories(repo: ContentRepository): { state: 'loading' | 'error' | 'empty' | 'ready'; categories: Category[]; retry(): void };
export function useGameRound(deps: { repo: ContentRepository; recent: RecentWordsStore; stats: StatsStore; analytics: Analytics; rand?: () => number }, categoryId: string): {
  round: RoundState | null; livesLeft: number; hint: string; hintUsed: boolean;
  guess(letter: string): void; useHint(): void; playAgain(): void; abandon(): void;  // abandon fires round_end 'abandoned'
};
export function useContentSync(repo: ContentRepository, analytics: Analytics): void; // launch + foreground ≥15 min, never surfaces errors (F-SYNC-01/03/05: applies new snapshot only when no round is active)
```

- [ ] Steps: failing tests per behavior — loading→ready transition; error exposes `retry` that re-invokes `sync` (F-CAT-03); zero-word category filtered + `content_integrity` tracked (F-CAT-04); `useGameRound` picks via `pickWord` with recents, records stats + `round_start`/`round_end`/`hint_used` events, `playAgain` re-picks in-category (F-END-01); sync-while-playing defers snapshot application until round ends (F-SYNC-05, tested with fake timers) → implement → pass → Commit: `feat(hooks): headless view-models shared by web and mobile`

### Task C7 (M3): Settings store

**Files:** Create: `packages/content-client/src/settings-store.ts` · Test: `test/settings-store.test.ts`
Produces `SettingsStore { sound, haptics, reduceMotionOverride — get/set, persisted }` (F-SET-01). Same TDD cycle. Commit: `feat(content): persisted settings store`

---

## 9 · Workstream D — Content service & publish pipeline (M1–M2)

> Expanded into `2026-07-17-wordfall-content-service.md` at M1 start; contracts below are frozen.

**Task D1 — Neon database + schema (staging).** Files: `apps/cms/drizzle/schema.ts` + generated migrations (staging branch on Neon — use Neon's branching for staging vs. prod). Tables: `categories(id, name, slug, emoji, color, sort_order, enabled, locale)`, `words(id, category_id fk, text, hint, difficulty, enabled)`, `changesets(id, status: draft|in_review|published, author, created_at)`, `changeset_items(changeset_id, entity, entity_id, patch jsonb)`, `publishes(content_version serial, changeset_id, payload_sha, published_by, published_at)`, `audit_log(actor, action, entity, before, after, at)`, `profiles(user_id, role: editor|publisher|admin)`. Authorization is app-layer (no RLS on Neon): every server action/route handler checks `profiles.role` before writing; only publishers may insert into `publishes`; game clients have **no** database access of any kind (read path is the CDN-cached `/v1/content` endpoint only — the Neon connection string lives solely in Railway env vars). Test: authorization unit tests on the guard helpers (editor cannot publish; unauthenticated request → 401; write routes reject non-SSO sessions).

**Task D2 — Materializer + upload.** Files: `apps/cms/src/server/materialize.ts`, test `materialize.test.ts`. Pure function `materialize(categories, words, config, version): ContentSnapshot` → validated by `parseSnapshot` (the same function clients run — CMS can never publish what a client would reject, by construction); serializer with stable key order so `payload_sha` is reproducible; publisher inserts the immutable `publishes` row (version, payload, sha) in one transaction, then purges the CDN path for `/v1/content`. TDD: materialize output parses; disabled entities included (clients filter — payload stays the single source of truth); size check calls `tooling/payload-budget.ts`.

**Task D3 — Publish endpoint + rollback.** Next.js server action `publishChangeset(changesetId)`: requires publisher role → runs validation gates (E5) → increments `content_version` → materialize → upload → purge → audit row. `rollbackTo(version)`: reads immutable version `K`'s payload row, republishes it as `v{N+1}` (F-CMS-07). Integration test against a local Postgres (same engine as Neon) with a fake CDN-purge client: publish → `/v1/content` ETag changes; rollback → content equals version `K` but `contentVersion` is `N+1`. Deploy note: Railway service for the CMS with `DATABASE_URL` pointing at the Neon staging branch; `railway.json` checked into `apps/cms/`.

**Task D4 — Publish canary (addition).** `.github/workflows/canary.yml`: hourly on staging — create canary changeset → publish → poll the CDN URL until the new `contentVersion` is observable → assert ≤ 5 min → rollback → alert on failure. This is the PRD's ≤5-min promise, continuously enforced, and doubles as the scripted core of the M4 live-ops drill.

---

## 10 · Workstream E — Admin CMS (M2–M3)

> Expanded into `2026-07-17-wordfall-cms.md` at M2 start. Next.js App Router on Railway + Auth.js SSO (Google Workspace provider) + Drizzle/Neon; UI built with the same design tokens (the CMS should feel like the product, not a spreadsheet).

- **E1 Roles & auth shell** — SSO login, role guard per route, `profiles` admin screen (F-CMS-01). Test: publisher-only routes 403 for editors (Playwright).
- **E2 Category CRUD** — form with live WCAG contrast validation: implement `contrastRatio(hex, '#20132B')` (WCAG relative-luminance formula) in `apps/cms/src/lib/contrast.ts` with unit tests (`#A78BFA` passes ≥4.5, `#3B2B4E` fails); publish-blocking (F-CMS-02). Emoji/icon picker; order via drag; enabled toggle.
- **E3 Word CRUD** — inline editing per category; difficulty auto-suggest (addition): `suggestDifficulty(text) = easy | medium | hard` from length + distinct-letter count, editor-overridable, unit-tested.
- **E4 Bulk CSV import** — papaparse; row-level validation report (row number + reason per failure); all-or-nothing transaction (F-CMS-03). Test: fixture CSV with 2 bad rows imports nothing and reports rows 3 & 7.
- **E5 Validation gates** — shared `validateChangeset()`: charset/length (reuses `WORD_TEXT_RE`), intra-category duplicate detection (normalized text), profanity screen via `obscenity` + custom list with logged override requiring a reason (F-CMS-04); soft warns: empty hint, pack <10; hard block <5. Unit-tested against a fixture changeset exercising every gate.
- **E6 Review & publish flow** — draft → in-review → publish; Publisher sees a field-level diff of the changeset vs. live (F-CMS-05); publish calls D3. E2E (Playwright): editor drafts 20 words → publisher reviews diff → publishes → staging CDN payload contains them — this scripted flow **is** the "≤10 min editor publish" success-metric rehearsal and the first half of the M2 gate.
- **E7 In-CMS preview** — renders any word with the real `startRound` + web `WordBoard` component, exactly as the game masks it (F-CMS-06) — the monorepo's payoff moment.
- **E8 Audit log screen + content style guide** — filterable audit table (F-CMS-07); `docs/content-style-guide.md`: tone, all-ages bar, hint-writing rules ("a hint never contains the answer's letters as a giveaway"), per-category conventions (Movies/Music titles-only, no likenesses).

---

## 11 · Workstream F — Design system implementation (M1–M3)

- **F0 Design artifacts** (designer, §4): Figma foundations + components + 4 surfaces + settings at 4 breakpoints; gallows SVG master with six named stroke paths (`head`, `torso`, `arm-l`, `arm-r`, `leg-l`, `legs-face`); motion prototypes. Exit: dev handoff review where every screen state (loading/empty/error included) exists in Figma before G/H build it.
- **F1 `packages/design-tokens`** — tokens as TS + CSS custom properties + RN-consumable JSON (style-dictionary); unit test asserts every fixed color passes 4.5:1 against Night where used as text. Commit gates G1/H1.
- **F2 Gallows asset pipeline** — one SVG source of truth in `packages/design-tokens/assets/gallows.svg`; build step emits a web component wrapper and a react-native-svg module with identical path ids + measured path lengths (needed for dash-offset draw-on). Test: generated path data identical across outputs.
- **F3 Storybook (web) + Expo component gallery (mobile)** — every §4 component with all states, including reduced-motion variants; visual regression via Chromatic (web) on PRs.

---

## 12 · Workstream G — Web app (M2–M4)

> Expanded into `2026-07-17-wordfall-web.md` at M2 start. Vite + React + `vite-plugin-pwa`; state = the shared hooks only (no extra state library — YAGNI).

- **G1 App shell & routing** — routes `/` (splash), `/categories`, `/play/:categoryId`; repo wiring: `ApiContentRepository(baseUrl, fetch, IdbSnapshotStore, seed)`; returning players (≥1 completed round, from StatsStore) land on `/categories` with splash reachable via back (F-SPL-03); background sync starts during splash (F-SPL-02). Size-limit armed: ≤ 300 KB gz initial; Fredoka/Inter subset via `@fontsource`, `font-display: swap`; confetti + settings code-split.
- **G2 Category grid** — CategoryTile/Skeleton/Error/Empty from `useCategories`; 2 columns phones / 3–4 tablet+desktop (F-CAT-01..05); category hue flows from payload into CSS var `--category`.
- **G3 Gameplay screen** — WordBoard (group-level wrap only), Keyboard with tri-state keys + physical keyboard listener, LivesHearts, HintLine, GallowsFigure draw-on ≈500 ms in `--category`; duplicate guess = no-op; reduced-motion honored globally (F-PLAY-03..09).
- **G4 Win/lose overlays** — appears only after final animation (≈550 ms, awaited via animation promise not a magic timeout); win confetti in category hue; lose reveals full word, missed letters distinct; Play again / Categories (F-END-01..03).
- **G5 PWA + offline** — precache app shell; snapshot already offline via idb; Playwright: `context.setOffline(true)` full round passes — the airplane-mode half of the M2 gate on web.
- **G6 (P1) Settings screen** — sound/haptics-n/a/reduce-motion/reset-stats/about+licenses+privacy links (F-SET-01..04).
- **G7 (P1) Hint button + streak on overlay** — wires `useHint` + StatsStore (F-PLAY-07, F-END-04).
- **G8 (P1) Sound** — `SoundManager` interface + howler impl, all cues behind the settings toggle, lazy-loaded (bundle budget).
- **Per-task testing:** component tests with Testing Library against hook fakes; axe-core assertions in component tests; Lighthouse CI budget (TTI ≤ 2.0 s on emulated 4G mid-tier) armed in G1.

---

## 13 · Workstream H — Mobile app (M2–M4)

> Expanded into `2026-07-17-wordfall-mobile.md` at M2 start. Expo + expo-router; Hermes; MMKV; Reanimated 3 + react-native-svg; EAS build/submit. Mirrors G1–G8 one-for-one (H1 shell/wiring with MmkvSnapshotStore · H2 grid · H3 gameplay with Reanimated stroke draw-on · H4 overlays · H5 airplane-mode E2E via Maestro — the M2 gate's mobile half · H6 settings · H7 hint/streak · H8 sound via expo-av + haptics via expo-haptics with `useHaptics` no-op on web).
- **Mobile-specific line items:** cold-start budget measured on the reference mid-tier Android from M2 weekly (perf task in CI via `react-native-performance` marks, F-PLAY-09/RN-perf risk); fallback tier that simplifies the gallows draw if the reference device drops below 60 fps (PRD risk mitigation — a static-stroke variant behind a device-class check); OS reduced-motion via `AccessibilityInfo`; 44 px targets audited in the component gallery.

---

## 14 · Workstream I — Analytics & observability (M1 pkg, M3 dashboards)

- **I1 `packages/analytics`** — §3.4 union type; PostHog transport with offline queue (events buffered in idb/MMKV, flushed on connectivity — sessions are offline by design); anonymous resettable install ID (uuid in storage, `reset()` regenerates); Sentry init helpers per platform with PII scrubbing and release tagging. TDD: queue flush order, reset generates new ID, event payloads match the union exactly (type-level test with `expectTypeOf`).
- **I2 Dashboards + alerts** — PostHog: open→category→round funnel; per-category completion & difficulty curves (the editors' "too hard" signal); version-adoption curve after each publish (the ≥90%-in-24 h metric); Sentry alert at crash-free <99.5%; CDN uptime probe on `/v1/content`; canary (D4) alert. Deliverable: dashboard links in `docs/runbook.md`.

---

## 15 · Workstream J — QA program (continuous; gates at M2/M3/M4)

- **J1 Contract & gate flows (M2)** — the fixture suite from C1 exercised in CMS (cannot publish invalid) and clients (reject invalid, keep previous); scripted M2 gate: Playwright (web) + Maestro (mobile) flow "new category appears post-publish without rebuild" pointed at staging, kept green on every release branch thereafter.
- **J2 E2E matrix (M3)** — per platform: win, lose, abandon, offline round, post-publish refresh (PRD E2E row). Devices: 2 iOS + 3 Android tiers + 4 browsers + 320 px web viewport.
- **J3 Accessibility audit (M3 gate)** — manual VoiceOver/TalkBack/NVDA scripts per surface (announcements for guesses/results via live regions, focus trap in overlays, keyboard-only full round); axe-core automated in CI from G2 on.
- **J4 Load test (M4 gate)** — k6 `tooling/k6/content-load.js`: 50× launch traffic against production CDN, mixed 200/304 (realistic ETag distribution), assert p95 ≤300 ms edge; origin-outage rehearsal: block origin, confirm CDN keeps serving + clients keep playing.
- **J5 Deterministic replay (addition)** — QA fixture format `{ seed words, seeded rand, guess script }` replayable against `game-core` to reproduce any field-reported round bug exactly.

---

## 16 · Workstream K — Launch & live-ops (M4)

- **K1 Store readiness** — App Store + Play listings, screenshots per device class from the component gallery, age rating 4+/Everyone questionnaires, **Apple privacy manifest + nutrition labels** ("Data Not Collected" — defensible because install ID is anonymous & resettable), **Play Data Safety** form; PWA install banner assets.
- **K2 Legal** — trademark/brand search "Wordfall" (both stores + registries, D6, due M2); privacy policy page (linked from F-SET-04); counsel review of the COPPA/GDPR posture and Movies/Music titles-only stance (PRD requires legal confirm at M4).
- **K3 Content load** — editors load 8 categories × ≥25 words via the CMS (using E4 CSV import + E8 style guide); difficulty dashboards reviewed; every word through profanity screen + Publisher review.
- **K4 Runbook + live-ops drill (M4 gate)** — `docs/runbook.md`: publish, verify propagation (<5 min), rollback, origin-outage response, kill-switch procedure (D9); drill executed on production infra by the content editor (not an engineer — that's the point), timed end-to-end ≤10 min.
- **K5 Launch checklist & staged rollout** — Play staged rollout 10→50→100%; Sentry + funnel dashboards on a war-room view; success-metric baseline captured for the 90-day targets and the day-30 monetization memo.

---

## 17 · Traceability matrix (every PRD requirement → task)

| PRD ID | Task(s) | | PRD ID | Task(s) |
|---|---|---|---|---|
| F-SPL-01..03 | G1/H1 | | F-CMS-01 | D1, E1 |
| F-CAT-01..05 | C6, G2/H2, A3 | | F-CMS-02 | E2 |
| F-PLAY-01 | B5, C5, C6 | | F-CMS-03 | E4 |
| F-PLAY-02 | B2/B4 (`maxWrong` from payload via C1→C6) | | F-CMS-04 | E5 |
| F-PLAY-03 | B1/B2 (+ G3/H3 wrap rule) | | F-CMS-05 | E6, D3 |
| F-PLAY-04 | B4, G3/H3 | | F-CMS-06 | E7 |
| F-PLAY-05..06 | F2, G3/H3 | | F-CMS-07 | D3, E8 |
| F-PLAY-07 | B6, G7/H7 | | F-CMS-08 (P2) | out of v1.0; scheduling columns exist in D1 |
| F-PLAY-08 | B9, C6 | | API contract | §3.5, D2/D3, C4 |
| F-PLAY-09 | G3/H3, H perf line, J2 | | Perf budgets | A2, G1 (size-limit, Lighthouse), H perf |
| F-END-01..04 | G4/H4, G7/H7 | | A11y | §4 spec, G/H per-task axe, J3 |
| F-SYNC-01..05 | C4, C6, G5/H5 | | Analytics table | §3.4, I1, I2 |
| F-SET-01..04 | C5, C7, G6/H6 | | Privacy/child safety | I1 (anonymous ID), K1/K2 |
| Success metrics | I2 dashboards, K5 baseline | | Risks table | D4 canary, H fallback tier, K4 runbook |
| M2 gate | J1 | | M3/M4 gates | J3, J4, K1–K5 |

Deliberately excluded (contractual non-goals): multiplayer, UGC packs, accounts, IAP, desktop. Deferred by design: monetization memo day-30 (K5 captures the data), share card + daily challenge + seasonal scheduling → v1.1 planning.

---

## 18 · Self-review record

- **Spec coverage:** every F-ID, gate, metric, risk-mitigation and open question maps to a task (§17); the only PRD items without v1.0 tasks are explicitly-deferred P2s.
- **Placeholder scan:** Workstreams D–K intentionally carry task-level (not step-level) detail per the scope note — each names exact files/contracts/tests and gets a sub-plan at milestone start; no "TBD/handle edge cases" remain.
- **Type consistency:** §3 contracts are referenced by name in B/C/E/G/H tasks (`parseSnapshot`, `SnapshotStore.read/write`, `pickWord`, `useGameRound`, `SyncResult`); `RecentWordsStore`/`StatsStore` names match between C5 and C6.

## Execution handoff

Start with A0→A3, then B and C in parallel (they only share `types.ts`). At M1 close, expand Workstream D's sub-plan; at M2 start, expand E/G/H. The M2 gate flow (J1) is the single most important deliverable in the program — schedule it, don't let it slip to "when the pieces are ready."
