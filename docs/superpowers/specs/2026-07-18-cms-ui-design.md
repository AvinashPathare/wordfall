# Wordfall CMS UI & Design Tokens — Design (Workstream E + F1)

Date: 2026-07-18 · Status: approved for planning · Expands: master plan §10 (Workstream E) + §11 F1, per the M2-start handoff. Builds on Workstream D (complete at `302ff5c`).

## Context

The content service (D) can publish, roll back, and serve `/v1/content`, but content can only be changed via SQL or the seed script. Workstream E builds the editor product: SSO'd, role-guarded CRUD over categories/words, validation gates, and the draft → review → publish flow that is the first half of the M2 gate. F1 (design tokens) is folded in as the opening task because the CMS must be styled from tokens ("the CMS should feel like the product") and F1 gates G1/H1 anyway.

Scope: **F1, E0 (absorbed D backlog), E1–E6, CP3.** Deferred to M3 per the master phases table: E7 in-CMS preview (needs G's WordBoard), E8 audit screen + content style guide.

## Decisions made in this design (2026-07-18, with stakeholder)

1. **Workstream order:** E next (over G/H), F1 folded in.
2. **Auth:** Auth.js (next-auth v5) with the Google Workspace provider env-gated — wired for real at **CP3** when the stakeholder supplies an OAuth client — plus a dev/test-only credentials login active only when `AUTH_DEV_LOGIN=1` and hard-blocked in production builds (guarded + tested). Playwright E2E uses the dev login. Roles come from the `profiles` table in both paths.

## Architecture decision: edits live in changesets, not live tables

D3 materializes *current table state* and the canary publishes hourly — direct-to-table edits would leak unreviewed drafts to players via the next canary publish. Therefore:

- `categories`/`words` tables hold **last-published state only**.
- Editor CRUD (E2/E3/E4) writes **`changeset_items` patches** against the editor's open draft changeset. Patch format: `entity: 'category' | 'word'`, `entityId`, `patch` = full desired row state for upserts or `{ "deleted": true }`. Full-state patches keep application idempotent and make diffs trivial (patch vs live row; absent live row = "new").
- `publishChangeset` (D3) gains a **patch-application step inside its existing transaction**: apply the changeset's patches to the tables → materialize → insert publish row → audit. This is the `beforeMaterialize` seam the D final review anticipated; no reshaping of the publish contract.
- Status flow `draft → in_review → published` is enforced at the E6 server-action layer, NOT inside `publishChangeset` (the canary's system changeset publishes directly and must keep working).
- One open draft changeset per author at a time (created lazily on first edit); publishers see all changesets in review.

## Task breakdown

### F1 — `packages/design-tokens`
Single source `tokens.json` (§4 exact values: Night `#20132B`, Panel `#2E1D3D`, Ink `#F4ECFF`, Gold `#FFB627`, Correct `#4ADE80`, Wrong `#F0587B`; Fredoka 500/600/700 display/letters/keys, Inter 400/500/600 body; motion tokens as data: reveal 180ms, keypress 90ms scale-0.92, stroke 500ms, overlay-delay 550ms, transition max 300ms). style-dictionary emits TS module + CSS custom properties + RN-consumable JSON. Unit tests: every fixed color used as text on Night (Ink, Gold, Correct, Wrong) passes contrast ≥ 4.5:1 (implements `contrastRatio` here — E2 reuses it); generated outputs agree with the source. Category hues stay payload data — never tokens.

### E0 — Absorbed D backlog
Materializer sortOrder tie-break (`|| id` — determinism hole with duplicate sortOrders, must land before the category editor); in-transaction `ifLatestIs` guard inside `rollbackTo` (closes the ms TOCTOU); migration dropping `publishes.contentVersion` serial default (explicit allocation is the only writer).

### E1 — Auth shell + roles + E2E harness
- Auth.js v5: Google provider (env-gated on `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`), dev credentials provider (email + role picker) active only when `AUTH_DEV_LOGIN=1 && NODE_ENV !== 'production'` — a unit test asserts the provider list excludes it under production env.
- `getSession()` (D1 stub) becomes real: session carries `{ userId: email, email, role, sso }`; **role resolved from `profiles` table** (the load-bearing authz step — explicit acceptance criterion). Bootstrap: `ADMIN_EMAILS` env (comma-separated) maps to admin when no profiles row exists; dev login's picked role writes/updates the profiles row (dev path only).
- Role-guarded route layout (editor area vs publisher area vs admin area); profiles admin screen (admin lists/updates roles) — F-CMS-01.
- Playwright harness: E2E DB is a PGlite wire-protocol server (`@electric-sql/pglite-socket`); named fallback if the spike (bounded, first step of the task) finds it unfit: `embedded-postgres`. `next dev` under Playwright with `AUTH_DEV_LOGIN=1`. E2E kept OUT of the root turbo gate (separate `e2e` script + CI job; browsers via `playwright install --with-deps chromium`).
- E2E: publisher-only route 403/redirect for editors.

### E2 — Category CRUD (writes patches)
Form with live WCAG contrast validation using F1's `contrastRatio(hex, NIGHT)` — publish-blocking, `#A78BFA` passes / `#3B2B4E` fails as pinned unit cases (F-CMS-02); emoji picker (curated grid, no heavy dep); drag ordering via `@dnd-kit` (writes `sortOrder` patches); enabled toggle; delete = `{deleted:true}` patch.

### E3 — Word CRUD
Inline editing per category; `suggestDifficulty(text)`: `n = letterCount + distinctLetterCount`; easy ≤ 11, medium 12–17, hard ≥ 18; editor-overridable; unit-tested with pinned examples (CAT→easy, ELEPHANT→medium, EXTRAVAGANZA→hard).

### E4 — Bulk CSV import
papaparse; columns `text,hint,difficulty?` for a chosen category; every row validated with E5's word rules; report lists row number + reason per failure; **all-or-nothing**: any invalid row → nothing imported (F-CMS-03); fixture CSV with bad rows 3 & 7 imports nothing and reports exactly those rows.

### E5 — `validateChangeset()` gates
Shared, pure, field-level-reporting validator (the rich reporter the D review earmarked here — `{ entity, entityId, field, rule, message, severity: 'block' | 'warn' }[]`): charset/length/whitespace rules **identical to schema 1.1** (validate candidate words through the actual `wordSchema`, not a re-implementation); intra-category duplicate detection on normalized text (case/whitespace-insensitive); profanity via `obscenity` + custom list file, override allowed only with a logged reason (audit row) (F-CMS-04); soft warns: empty hint, category < 10 enabled words; hard block: < 5. Unit-tested against a fixture changeset exercising every gate. Wired in front of `materialize` in the E6 publish action AND run live in the editor UI.

### E6 — Review & publish flow
Draft → in-review (editor submits) → publish (publisher only). Patch application added to `publishChangeset`'s transaction (apply → materialize → publish row → changeset `published` → audit). Publisher sees field-level diff of changeset vs live tables (F-CMS-05). Publish action runs `validateChangeset` (blockers stop publish; warns display). Playwright E2E: editor drafts a category + 20 words → publisher reviews diff → publishes → `/v1/content` (local server) contains them — the "≤10 min editor publish" rehearsal and first half of the M2 gate. Staging variant documented for post-CP1.

### CP3 — Manual checkpoint (stakeholder)
Google Cloud OAuth client created (Workspace-restricted); `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`/`AUTH_SECRET`/`ADMIN_EMAILS` set on Railway; verify: real SSO login works, dev login absent in the production build, role assignment via profiles screen.

## Testing strategy
Unit/integration: vitest + PGlite as in D (server actions tested as functions against PGlite; UI components with @testing-library/react where logic warrants). E2E: Playwright + dev login + PGlite-socket DB, out of the root gate. All local; no cloud, no Docker.

## Security
Dev login triple-gated (env flag, non-production, provider-list test). Writes SSO+role-guarded at the server-action layer (never client-trusted). Profanity overrides audited with actor + reason. No secrets committed; env names documented in the runbook (extended, not forked).

## Out of scope
E7 preview, E8 audit screen/style guide (M3); G/H apps; I-series purge client; real Google credentials (CP3 is stakeholder-owned).

## Milestone tie-in
E6's E2E is the first half of the M2 gate; the full gate (CMS → all three clients, airplane-mode round) completes once G/H exist. After E: G (web app) per the M2 swimlane.
