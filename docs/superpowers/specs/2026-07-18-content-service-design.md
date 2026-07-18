# Wordfall Content Service & Publish Pipeline — Design (Workstream D)

Date: 2026-07-18 · Status: approved for planning · Expands: `docs/superpowers/plans/2026-07-17-wordfall-implementation.md` §9 (Workstream D), per the M1-close handoff.

## Context

M1 foundation is complete at `97c8246`: game core (B), content schema/client/hooks (C), CI + lint invariants (A). Clients consume a published snapshot via the frozen §3.3/§3.5 contracts; nothing yet produces one. Workstream D builds the producer: database schema, materializer, publish/rollback endpoint serving `/v1/content`, and the ≤5-minute publish canary.

Frozen inputs (not revisited here):
- §3.5 HTTP contract: `GET /v1/content` + `If-None-Match` → 200 (`ETag`, `Cache-Control: public, max-age=300`) | 304; ETag = `"v<contentVersion>-<sha256[0..8] of body>"`; one immutable `publishes` row per publish; rollback = re-materialize version K as new version N+1 (never a pointer rewind).
- Master-plan decision D1: Neon (serverless Postgres, staging via Neon branching) + Railway (hosting) + Cloudflare CDN + Auth.js SSO + Drizzle migrations.
- The service lives in `apps/cms` (Next.js App Router) — Workstream D builds its server side only; the CMS UI is Workstream E.
- D2 invariant: the materializer's output is validated by the same `parseSnapshot` clients run — the CMS can never publish what a client would reject, by construction.

## Decisions made in this design (2026-07-18, with stakeholder)

1. **Local-first, deploy-gated execution.** Every task is built and TDD-verified against local infrastructure (PGlite Postgres, fake CDN-purge client, mock content endpoint). Cloud provisioning is isolated into two explicit manual checkpoints (below) so no task blocks on account credentials.
2. **Schema 1.1 amendment approved** (closes the M1 review's length-cap finding): `id`/`categoryId` `.max(64)`, `emoji` `.max(16)`, `locale` `.max(35)`, `publishedAt` `.datetime()`, `categories` `.max(200)`, `words` per snapshot-category `.max(20000)`. Pure tightening; clients accept any `1.x` per the major-version rule, so no client code changes.
3. **Carried-over backlog folds into an opening hygiene task (D0)** rather than staying parked.
4. **Internal-packages posture (to be recorded as ADR 0001 in D0):** workspace packages export raw TypeScript (`"." : "./src/index.ts"`). Vite/Metro consume natively; Next.js apps declare them in `transpilePackages`; node-run tooling executes via `tsx` (settles the `--experimental-strip-types` blocker documented in `tooling/generate-seed.ts`); turbo's `build` task stays vestigial until an app needs build artifacts.
5. **Integration-test database: PGlite** (`@electric-sql/pglite`) driven through Drizzle — real Postgres semantics in-process, no Docker dependency, CI-friendly. A `docker-compose.yml` ships as optional dev convenience only. What PGlite cannot prove (real CDN behavior, real latency), the staging smoke test (CP1) and canary (D4) prove.

## Task breakdown

### D0 — Hygiene + ADR (carried-over M1 backlog)
- `tooling/` adopts the shared eslint `createConfig` factory with the TS parser so its `.ts` files are actually linted; recursive tsconfig `include`.
- content-client: barrel node-import smoke test (`import * as x from '../src/index'` under plain vitest node env, no jsdom).
- `tooling/generate-seed.ts`: normalize trailing slash when joining `baseUrl` + path; test both URL shapes.
- `docs/adr/0001-internal-packages.md` per decision 4.
- Success: root gate green; ADR committed; no behavior changes beyond the URL-join fix.

### D1a — Schema 1.1 (packages/content-schema)
- Apply decision-2 caps + `publishedAt: .datetime()`; bump emitted/reference schema version to `"1.1"` where the schema declares it; fixtures updated (`valid.json` gains a strict-ISO `publishedAt`; new rejection fixtures for each cap).
- Tests: one rejection per cap; `future-minor.json` (`"1.7"`) still accepted; existing client suites (content-client, game-hooks) stay green — proves pure tightening.

### D1 — apps/cms scaffold + database schema + auth guards
- New workspace app `apps/cms`: Next.js App Router, TypeScript, `transpilePackages` per ADR; joins the root turbo gate (`lint`, `typecheck`, `test`).
- `apps/cms/drizzle/schema.ts` — tables exactly per master plan D1: `categories`, `words`, `changesets`, `changeset_items`, `publishes`, `audit_log`, `profiles`; drizzle-kit generated migrations checked in.
- Role-guard helpers (pure functions over a session shape): `requireRole(session, role)` etc. Unit tests: editor cannot publish; unauthenticated → 401; non-SSO session rejected. Authorization is app-layer (no RLS); only publishers insert into `publishes`.
- Auth.js: config stub, env-gated (Google Workspace provider wired for real in E1). No UI.
- Clients never get database access; `DATABASE_URL` exists only in deployment env vars.

### D2 — Materializer (apps/cms/src/server/materialize.ts)
- Pure `materialize(categories, words, config, version): ContentSnapshot`; output must satisfy `parseSnapshot` (imported from `@wordfall/content-schema` — server side may import it directly; the client-side boundary rule is unchanged).
- Stable serialization (sorted keys) so `payload_sha` is reproducible; sha256 helper.
- Disabled entities are included in the payload (clients filter — payload remains the single source of truth).
- Size check invokes the existing `tooling/payload-budget.ts` logic against the serialized payload.
- TDD: output parses; determinism (same input → same sha); budget breach fails.

### D3 — /v1/content + publish + rollback
- Route handler `GET /v1/content`: serves latest `publishes` row; `ETag "v<version>-<sha8>"`; `Cache-Control: public, max-age=300`; `If-None-Match` match → 304.
- `publishChangeset(changesetId)` server action: publisher role → validation gates (delegated: full gate suite is E5; D3 runs schema validation + budget) → next `content_version` → materialize → insert immutable row (one transaction) → CDN purge (injected purge client) → audit row.
- `rollbackTo(version)`: reads immutable version K's payload, republishes as N+1 (F-CMS-07).
- Integration tests on PGlite + fake purge client: publish → ETag changes; 304 flow; rollback → content equals K, `contentVersion` = N+1; non-publisher rejected; failed validation publishes nothing.
- Deploy artifacts: `railway.json`, env-var manifest, `docs/runbook-content-service.md` (provisioning steps for CP1).

### CP1 — Manual checkpoint: staging goes live
Stakeholder provisions from the runbook: Neon project + staging branch, Railway service (`DATABASE_URL`, auth secrets), Cloudflare zone/CDN in front. Then `tooling/smoke-content-service.ts` (written in D3, tsx-run) verifies the live staging URL: 200 + ETag shape + max-age header + 304 on replay. Execution pauses here for credentials/URLs; everything after runs again without me holding secrets.

### D4 — Publish canary
- `tooling/canary.ts`: create canary changeset → publish → poll CDN URL until new `contentVersion` observable → assert ≤5 min → rollback → nonzero exit on failure. Fetch + clock injected; TDD locally against a mock endpoint (success, slow-propagation failure, rollback-failure paths).
- `.github/workflows/canary.yml`: hourly on staging, alerts on failure (GitHub Actions failure notification; richer alerting arrives with I2).

### CP2 — Manual checkpoint: canary armed
Repo secrets set (staging URL, publish credentials); workflow enabled; first green run observed. This is the PRD ≤5-min promise under continuous enforcement and the scripted core of the M4 live-ops drill.

## Testing strategy summary
Unit + integration all local: PGlite for anything touching SQL; fake purge client; injected fetch/clock for canary logic; determinism tests for the materializer. Real-infra risk is covered exactly at the checkpoints (smoke script, canary). No test requires Docker or cloud credentials.

## Security
- No secrets in the repo; env-var manifest documents names only.
- Write path: SSO session + role guard on every server action; publishers only for `publishes`; audit row per publish/rollback.
- Read path: public CDN-cached endpoint only; rate limiting at the CDN (documented in runbook, not app code).
- Payloads remain untrusted input to clients regardless of producer validation (defense in depth already shipped in C).

## Out of scope (explicitly)
- CMS UI, CSV import, review flow, profanity gates (Workstream E; D3's publish action delegates to E5's `validateChangeset` when it exists — until then schema validation + budget check gate publishes).
- Analytics transport, `content_sync` dashboards (I1/I2); adding `'storage'` to `SyncResult` (spec-owner + C, before I1).
- Web/mobile app wiring of `generate-seed` (G/H).

## Milestone tie-in
D complete + CP1/CP2 green = content service live on staging with enforced publish latency — the producer half of the M2 gate ("new category via CMS → all 3 clients, zero code"). Workstream E builds the editor surface on top.
