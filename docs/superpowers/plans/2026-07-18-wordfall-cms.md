# Wordfall CMS UI & Design Tokens Implementation Plan (Workstream E + F1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the editor product — design tokens, SSO'd role-guarded CRUD over changeset patches, validation gates, and the draft → review → publish flow that is the first half of the M2 gate.

**Architecture:** Live tables hold last-published state only; all editing writes `changeset_items` patches (full desired row state, or `{deleted:true}`); `publishChangeset` gains a patch-application step inside its existing transaction. Auth.js v5 with env-gated Google + triple-gated dev login; roles resolved from `profiles`. UI is Next.js App Router server components + server actions styled from `@wordfall/design-tokens`. Unit/integration on PGlite as in D; Playwright E2E (dev login + PGlite-socket DB) outside the root gate.

**Tech Stack:** style-dictionary, next-auth@5 (Auth.js), @dnd-kit, papaparse, obscenity, @playwright/test, @electric-sql/pglite-socket (fallback: embedded-postgres).

**Spec:** `docs/superpowers/specs/2026-07-18-cms-ui-design.md` (approved 2026-07-18). Supersedes the master plan's placeholder name `2026-07-17-wordfall-cms.md`.

## Global Constraints

- Tables = last-published state ONLY. Nothing but `publishChangeset` (patch application) and the canary/seed scripts may write `categories`/`words`. Editor CRUD writes `changeset_items` patches exclusively.
- Patch format (frozen for this workstream): `entity: 'category' | 'word'`, `entityId`, `patch` jsonb = full desired row state (same field names as the Drizzle row) for upsert, or `{ "deleted": true }` for delete.
- Status flow `draft → in_review → published` enforced in E6 server actions, NEVER inside `publishChangeset` (canary publishes its own draft changeset directly and must keep working).
- Dev login: active only when `AUTH_DEV_LOGIN=1 && NODE_ENV !== 'production'`; a test must assert the provider list excludes it under production env. Real writes always SSO+role-guarded at the server-action layer.
- Role resolution from `profiles` is the load-bearing authz step (E1 acceptance criterion). Bootstrap: `ADMIN_EMAILS` env → admin when no profiles row.
- Validation rules must be IDENTICAL to schema 1.1 — validate candidate words through the actual `wordSchema`/`categorySchema` from `@wordfall/content-schema`, never a re-implementation.
- Design: all CMS styling from `@wordfall/design-tokens` (Night `#20132B` · Panel `#2E1D3D` · Ink `#F4ECFF` · Gold `#FFB627` · Correct `#4ADE80` · Wrong `#F0587B`; Fredoka display / Inter body). Category hues remain payload data, never tokens. The content-is-config lint rule stays satisfied: token values live in the tokens package + config, not app literals (extend the eslint `allowedHexColors` from the token source if needed).
- Local-first: no cloud credentials in any task; CP3 (Google OAuth) is a stakeholder checkpoint. No Docker; PGlite everywhere; E2E DB via PGlite-socket.
- Gates: root `pnpm turbo lint typecheck test` green before every commit; E2E (`pnpm --filter @wordfall/cms e2e`) green before each task-final commit from E1 on, but NOT part of the root turbo gate.
- Every commit ends with trailer: `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`; commits on `main`.

---

## Task F1: `packages/design-tokens`

**Files:**
- Create: `packages/design-tokens/tokens.json`, `packages/design-tokens/build.ts` (style-dictionary config+runner), generated `src/index.ts` + `dist/tokens.css` + `dist/tokens.rn.json` (generated files committed — consumers are raw-TS importers), `test/tokens.test.ts`, `src/contrast.ts`
- Modify: `packages/design-tokens/package.json` (exports `.`, `./tokens.css`, `./tokens.rn.json`; script `generate`), its tsconfig/vitest per content-schema precedent

**Interfaces:**
- Produces: `tokens` object (TS): `tokens.color.night = '#20132B'` etc. (night/panel/ink/gold/correct/wrong), `tokens.font` (fredoka weights 500/600/700, inter 400/500/600), `tokens.motion` (`reveal: 180`, `keypress: 90`, `keypressScale: 0.92`, `stroke: 500`, `overlayDelay: 550`, `transitionMax: 300` — numbers, ms); `contrastRatio(hexA: string, hexB: string): number` (WCAG relative luminance); CSS custom properties `--wf-color-night` etc.; RN JSON mirror.

- [ ] **Step 1: Failing tests:**

```ts
it('exposes the six fixed chrome colors with exact PRD values', ...);        // night '#20132B' … wrong '#F0587B'
it('contrastRatio implements WCAG: #A78BFA vs night ≥ 4.5, #3B2B4E vs night < 4.5', ...);
it('every fixed color used as text on Night passes 4.5:1 (ink, gold, correct, wrong)', ...);
it('motion tokens are reduced-motion-eligible data (numbers, ms), not CSS strings', ...);
it('generated CSS custom properties and RN JSON agree with tokens.json', ...); // parse dist outputs, compare values
```

- [ ] **Step 2: RED** → **Step 3:** write `tokens.json` (single source), `contrast.ts` (relative-luminance formula), style-dictionary build emitting the three outputs; run `pnpm --filter @wordfall/design-tokens generate`; commit generated outputs. If style-dictionary v4/v5 fights the raw-TS posture, a hand-rolled ~60-line generator in `build.ts` is an allowed fallback — note it in the report.
- [ ] **Step 4: GREEN → root gate → Commit:** `feat(tokens): design tokens with WCAG contrast guarantee (F1)`

---

## Task E0: Absorbed Workstream D backlog

**Files:**
- Modify: `apps/cms/src/server/materialize.ts` (tie-break), `apps/cms/src/server/publish.ts` (in-transaction guard), `apps/cms/app/api/canary/rollback/route.ts` (drop pre-read guard, delegate), `apps/cms/drizzle/schema.ts` + generated migration 0002 (drop `publishes.contentVersion` serial default → plain `integer` PK), tests: `test/materialize.test.ts`, `test/publish.test.ts`, `test/canary-routes.test.ts`, `test/db.test.ts` (serial test now supplies explicit versions)

**Interfaces:**
- `rollbackTo(db, session, version, deps)` gains optional `deps.ifLatestIs?: number` — when set, the check "latest === ifLatestIs" happens INSIDE the transaction (select … for update of the latest row) and returns `{ skipped: true }` without inserting when stale. Route passes it through instead of pre-reading.
- Produces: deterministic category ordering under duplicate sortOrder.

- [ ] Steps (TDD each): failing test — two categories same sortOrder, permuted input → identical body/sha (tie-break `sortOrder` then `id`) → fix `materialize.ts` comparator → GREEN. Failing test — rollbackTo with `ifLatestIs` stale inside the same transaction skips (simulate by publishing between read and call — direct function-level test: publish v2 after capturing latest=v1, call with ifLatestIs:1, expect skipped, no new row) → move guard into transaction → GREEN; route test updated (behavior identical from HTTP view). Migration 0002 drop default; `db.test.ts` serial test rewritten to explicit versions (documents the invariant). Root gate. **Commit:** `fix(cms): materializer tie-break, transactional rollback guard, explicit-only version allocation (E0)`

---

## Task E1: Auth shell, roles, Playwright harness

**Files:**
- Create: `apps/cms/src/server/auth.ts` (Auth.js config: providers, callbacks), `apps/cms/app/api/auth/[...nextauth]/route.ts`, `apps/cms/src/server/roles.ts` (`resolveRole(db, email): Promise<Role>` — profiles row → `ADMIN_EMAILS` fallback → null), `apps/cms/app/(cms)/layout.tsx` (token-styled shell + session gate), `apps/cms/app/(cms)/admin/profiles/page.tsx` + `src/server/actions/profiles.ts` (admin list/update roles), `apps/cms/app/login/page.tsx`, `apps/cms/playwright.config.ts`, `apps/cms/e2e/helpers/` (dev-login helper, DB server bootstrap), `apps/cms/e2e/auth.spec.ts`, `apps/cms/test/auth-providers.test.ts`, `apps/cms/test/roles.test.ts`
- Modify: `apps/cms/src/server/session.ts` (stub → real: reads Auth.js session, resolves role via `resolveRole`, `sso: provider === 'google'`), `apps/cms/package.json` (deps + `e2e` script), `.github/workflows/ci.yml` (separate e2e job: install chromium, run `pnpm --filter @wordfall/cms e2e`), runbook env table (+`AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `AUTH_DEV_LOGIN`, `ADMIN_EMAILS`)

**Interfaces:**
- Consumes: D1 `Session`/guards (shape unchanged — `sso` true only for Google logins; dev login sets `sso: true` ONLY under the dev gate so guards pass in dev/test — document this explicitly in auth.ts).
- Produces: working `getSession()`; `resolveRole`; login page (Google button when configured; dev form with email + role select when `AUTH_DEV_LOGIN=1`); role-gated layout groups: `(cms)` requires session; `/admin/*` requires admin; publisher-only routes under `/review` (E6 fills them).
- E2E harness contract for later tasks: `pnpm --filter @wordfall/cms e2e` boots PGlite-socket server + `next dev` with `DATABASE_URL=postgres://localhost:<port>/main`, `AUTH_DEV_LOGIN=1`; helper `loginAs(page, email, role)`.

- [ ] **Step 1 (bounded spike, ≤45 min):** prove `@electric-sql/pglite-socket` serves Drizzle's postgres-js driver end-to-end (connect, run migrations, select). If it fails: switch to `embedded-postgres` and note it. Record the choice + evidence in the report.
- [ ] **Step 2: Failing unit tests:**

```ts
it('production env excludes the dev credentials provider from the provider list', ...); // build providers with NODE_ENV=production + AUTH_DEV_LOGIN=1 → only google (or none)
it('dev provider present only when AUTH_DEV_LOGIN=1 and not production', ...);
it('resolveRole: profiles row wins; ADMIN_EMAILS fallback grants admin; otherwise null', ...);
it('getSession maps auth session → Session with role from profiles and sso flag', ...);   // mock auth() boundary only
```

- [ ] **Step 3: RED → implement auth.ts/roles.ts/session.ts → GREEN.**
- [ ] **Step 4: Login page + (cms) layout + profiles admin screen** (server actions guarded `requireRole(session,'admin')`; PGlite tests for the actions: non-admin 403, update persists).
- [ ] **Step 5: Playwright harness + failing E2E:** `auth.spec.ts`: unauthenticated → redirected to /login; editor via dev login reaches /categories placeholder; editor hitting /admin/profiles → 403 page; admin reaches it. RED (routes missing) → implement → GREEN.
- [ ] **Step 6: Root gate + e2e + Commit:** `feat(cms): auth.js shell with role resolution, dev login, playwright harness (E1)`

---

## Task E2: Category CRUD (patches)

**Files:**
- Create: `apps/cms/src/server/changesets.ts` (`openDraftFor(db, session): Promise<changesetId>` — one open draft per author, lazily created; `upsertPatch(db, changesetId, entity, entityId, patch)`; `listPatches(db, changesetId)`; `effectiveCategories(db, changesetId)` — live tables + patches overlay, the editor's working view), `src/server/actions/categories.ts` (create/update/delete/reorder/toggle — all patch writes, all `requireRole(session,'editor')`+), `app/(cms)/categories/page.tsx` + form components (client components only where interactivity demands: form, drag list, emoji grid), `test/changesets.test.ts`, `test/category-actions.test.ts`, `e2e/categories.spec.ts`
- Modify: none outside cms.

**Interfaces:**
- Consumes: F1 `contrastRatio` + tokens; E1 session/guards; patch format (Global Constraints).
- Produces: `changesets.ts` overlay API (E3/E4/E6 reuse it — E6's diff = same patches vs live rows).

- [ ] Steps (TDD): failing tests — `openDraftFor` creates one draft then reuses it; `upsertPatch` upserts by (changeset, entity, entityId) — second write replaces; `effectiveCategories` overlays create/edit/delete patches over live rows sorted by sortOrder,id; action tests: editor can patch, viewer-less session 401, contrast-failing color (`#3B2B4E`) rejected with field error `color`, `#A78BFA` accepted; reorder writes sortOrder patches for affected rows. → implement → GREEN. UI: categories list (effective view, badge for patched/new/deleted rows), form with live contrast meter (blocks save), emoji grid (curated ~120 emoji constant — config, not content), @dnd-kit reorder, enabled toggle. E2E: editor creates category via UI → appears with "draft" badge; live tables unchanged (assert via a debug/test-only route or direct DB read in the test server context). Root gate + e2e. **Commit:** `feat(cms): category editor over changeset patches with live WCAG gate (E2)`

---

## Task E3: Word CRUD + difficulty suggestion

**Files:**
- Create: `apps/cms/src/lib/suggest-difficulty.ts` + `test/suggest-difficulty.test.ts`, `src/server/actions/words.ts`, `app/(cms)/categories/[id]/words/page.tsx` (inline-edit table), `test/word-actions.test.ts`, `e2e/words.spec.ts`
- Modify: `src/server/changesets.ts` (+`effectiveWords(db, changesetId, categoryId)`)

**Interfaces:**
- Produces: `suggestDifficulty(text: string): 'easy' | 'medium' | 'hard'` — `n = letterCount + distinctLetterCount` (letters only, case-insensitive); easy n ≤ 11, medium 12–17, hard ≥ 18.

- [ ] Steps (TDD): failing tests — pinned examples CAT→easy (n=6), ELEPHANT→medium (n=15), EXTRAVAGANZA→hard (n=21), hyphens/spaces ignored in counts (STAR WARS: letters 8, distinct 7 → n=15 medium); word actions validate via actual `wordSchema` (charset/length/whitespace errors surface as field errors), suggestion applied when difficulty omitted, editor override respected, delete patch; `effectiveWords` overlay. → implement → GREEN. UI: inline table (text/hint/difficulty/enabled), suggestion shown as placeholder with override select. E2E: add word with invalid text ("A ") → inline schema error; valid word appears with suggested difficulty. Root gate + e2e. **Commit:** `feat(cms): word editor with difficulty auto-suggestion (E3)`

---

## Task E4: Bulk CSV import

**Files:**
- Create: `apps/cms/src/server/csv-import.ts` (`parseWordsCsv(text): { rows, errors: {row, reason}[] }` pure), `src/server/actions/import.ts` (transactionally writes patches only if zero errors), `app/(cms)/categories/[id]/import/page.tsx`, `test/csv-import.test.ts`, fixture `test/fixtures/words-with-2-bad-rows.csv`, `e2e/import.spec.ts`
- Modify: none.

- [ ] Steps (TDD): failing tests — fixture with bad rows 3 & 7 (row 3: text `"A "` whitespace violation; row 7: 25-char text) → `errors` names exactly rows 3 and 7 with reasons, zero patches written (all-or-nothing asserted via `listPatches`); clean fixture imports N word patches; header row required (`text,hint,difficulty`), difficulty optional → suggestion fills it; duplicate texts within the file → error. → implement (papaparse; validation via E3's word rules) → GREEN. E2E: upload bad fixture → report lists rows 3 & 7, nothing imported. Root gate + e2e. **Commit:** `feat(cms): all-or-nothing csv import with row-level validation report (E4)`

---

## Task E5: `validateChangeset()` gates

**Files:**
- Create: `apps/cms/src/server/validate-changeset.ts`, `apps/cms/src/server/profanity-list.ts` (custom additions, config), `test/validate-changeset.test.ts` (fixture changeset exercising every gate)
- Modify: `src/server/actions/{categories,words,import}.ts` (surface live blockers/warns in editor UI responses)

**Interfaces:**
- Produces: `validateChangeset(db, changesetId): Promise<Finding[]>` where `Finding = { entity, entityId, field, rule, message, severity: 'block' | 'warn' }`; `rule ∈ 'schema' | 'duplicate' | 'profanity' | 'empty-hint' | 'pack-small' | 'pack-tiny' | 'contrast'`. Profanity override: `overrideProfanity(db, session, changesetId, entityId, reason)` — requires editor+, writes audit row `action:'profanity-override'` with reason; overridden findings drop to `warn`.

- [ ] Steps (TDD): failing tests over one fixture changeset — schema-violating word (via wordSchema, field-level), intra-category normalized duplicate ("Cat"/"CAT  " collide), profanity hit from `obscenity` EN preset + custom-list hit, override with reason downgrades + audits (no reason → rejected), empty hint warn, 9-enabled-words warn (`pack-small`), 4-enabled-words block (`pack-tiny`), contrast block on category color, all-clean changeset → `[]`. → implement (evaluate against the E2 overlay = post-patch state) → GREEN. Root gate + e2e (existing specs still green). **Commit:** `feat(cms): field-level changeset validation gates with audited profanity override (E5)`

---

## Task E6: Review & publish flow

**Files:**
- Create: `src/server/actions/review.ts` (`submitForReview`, `returnToDraft`, `publish` — the last runs `validateChangeset`, blocks on `block` findings, then calls `publishChangeset`), `src/server/apply-patches.ts` (`applyChangesetPatches(tx, changesetId)` — upserts/deletes rows from patches), `app/(cms)/review/page.tsx` (publisher queue) + `app/(cms)/review/[id]/page.tsx` (field-level diff view), `test/apply-patches.test.ts`, `test/review-actions.test.ts`, `e2e/publish-flow.spec.ts`
- Modify: `apps/cms/src/server/publish.ts` — `PublishDeps` gains optional `applyPatches?: (tx: Tx, changesetId: number) => Promise<void>` invoked INSIDE the transaction before materialize (canary/seed paths pass nothing → behavior unchanged; regression-proven by existing tests).

**Interfaces:**
- Consumes: everything above. Status flow enforced here: `submitForReview` (author, draft→in_review), `publish` (publisher, in_review only — 409 otherwise), `returnToDraft` (publisher or author).
- Produces: the M2-gate-rehearsal E2E.

- [ ] Steps (TDD): failing tests — `applyChangesetPatches` upserts new category+words, applies edits, deletes (rows gone), leaves untouched rows alone; publish action: editor 403, draft 409, in_review + blockers 422 with findings, clean → tables updated + publish row + changeset published + audit, all in ONE transaction (throw injected after apply → nothing persisted); diff data: new/changed/deleted per field vs live. → implement → GREEN. UI: review queue (in_review changesets), diff view (per entity, per field, old→new, token-styled), publish button with findings panel. E2E (the rehearsal): dev-login editor → create category (valid color) + 20 words via CSV → submit for review → dev-login publisher → open diff (sees 20 adds) → publish → GET `/v1/content` from the test server → payload contains the category and 20 words → replay canary-style second publish keeps versions consistent. Root gate + e2e. **Commit:** `feat(cms): draft→review→publish flow with transactional patch application (E6)`

> **CP3 — MANUAL CHECKPOINT (stakeholder):** create the Google Cloud OAuth client (Workspace-restricted); set `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `ADMIN_EMAILS` on Railway; deploy; verify real SSO login, dev login absent from the production build (`AUTH_DEV_LOGIN` unset), assign a second user's role via /admin/profiles. Runbook section added in E1 documents the exact steps.

---

## Execution handoff

F1 → E0 → E1 → E2 → E3 → E4 → E5 → E6 → (CP3 stakeholder). Final whole-workstream review after E6, then hand CP3 + the staging M2-gate rehearsal (post-CP1) to the stakeholder. After E: Workstream G (web app) per the M2 swimlane.

## Self-review record

- **Spec coverage:** every spec section maps: F1→tokens+contrast; E0→three backlog items; E1→auth/roles/harness/CP3 prep; E2→category CRUD+contrast gate; E3→words+suggestion; E4→CSV; E5→gates+override; E6→flow+patch application+M2 rehearsal. Architecture decision (patches-not-tables) enforced via Global Constraints + E2's "live tables unchanged" E2E assertion.
- **Placeholder scan:** none; heuristic thresholds, patch format, Finding shape, status codes (401/403/409/422), fixture rows all pinned.
- **Type consistency:** `openDraftFor`/`upsertPatch`/`effectiveCategories`/`effectiveWords` (E2/E3) match E4/E5/E6 consumers; `Finding` shape consistent E5→E6; `applyPatches` hook signature matches `PublishDeps` extension; `contrastRatio` defined in F1, consumed E2/E5.
