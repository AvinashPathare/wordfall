# Wordfall Content Service & Publish Pipeline Implementation Plan (Workstream D)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the content producer — database schema, materializer, `/v1/content` publish/rollback endpoint, and the ≤5-minute publish canary — fully TDD'd against local infrastructure, with cloud provisioning isolated into two manual checkpoints.

**Architecture:** The service is the server side of `apps/cms` (Next.js App Router; UI comes in Workstream E). Drizzle ORM defines the seven-table schema; a pure materializer converts DB rows into a `ContentSnapshot` that must pass the same `parseSnapshot` clients run; `/v1/content` serves the latest immutable `publishes` row with ETag/304 semantics; a canary script continuously proves the publish-to-CDN latency promise. Integration tests run on PGlite (in-process Postgres) with injected fakes for CDN purge, fetch, and clocks.

**Tech Stack:** Next.js (App Router, `transpilePackages`), Drizzle ORM + drizzle-kit, PGlite (tests) / postgres-js (runtime), zod via `@wordfall/content-schema`, vitest, tsx for node-run tooling.

**Spec:** `docs/superpowers/specs/2026-07-18-content-service-design.md` (approved 2026-07-18). Supersedes the master plan's placeholder name `2026-07-17-wordfall-content-service.md`.

## Global Constraints

Copied from the master plan / approved spec. Every task's requirements implicitly include these.

- §3.5 frozen: `GET /v1/content` with `If-None-Match: <etag>` → `200` + snapshot JSON (with `ETag`, `Cache-Control: public, max-age=300`) | `304`. ETag = `"v<contentVersion>-<sha256[0..8] of body>"` (first 8 hex chars). One immutable `publishes` row per publish. Rollback = re-materialize version K as a NEW version N+1, never a pointer rewind.
- Publish-to-player latency ≤ 5 minutes, no client release ever.
- Payload < 100 KB gzipped at 10×50 scale (existing `tooling/payload-budget.ts` is the arbiter).
- The materializer's output MUST be validated by `parseSnapshot` from `@wordfall/content-schema` — the CMS can never publish what a client would reject.
- Clients accept any `1.x` schema; this workstream bumps the emitted `schemaVersion` to `"1.1"` (approved caps amendment). Disabled entities are INCLUDED in payloads (clients filter).
- Security: `DATABASE_URL` and all secrets live only in deployment env vars (never committed); clients never touch the database; every write path checks `profiles.role` app-layer (no RLS); only publishers insert into `publishes`; every publish/rollback writes an `audit_log` row; read path is the public CDN-cached endpoint only.
- Local-first execution (stakeholder decision 2026-07-18): no task may require cloud credentials. Cloud work happens only at checkpoints CP1/CP2, which are documentation + stakeholder actions, not build tasks.
- Tests: PGlite for anything touching SQL; fakes injected for purge/fetch/clock; no Docker, no network in any test.
- Every package gate: `pnpm turbo lint typecheck test --filter=<pkg>` green before each commit; root gate green before each task's final commit.

---

## Task D0: Tooling hygiene + internal-packages ADR

**Files:**
- Modify: `tooling/eslint.config.cjs`, `tooling/tsconfig.json`, `tooling/generate-seed.ts`, `tooling/generate-seed.test.ts`
- Create: `packages/content-client/test/barrel-import.test.ts`, `docs/adr/0001-internal-packages.md`

**Interfaces:**
- Consumes: `createConfig` from `@wordfall/config/eslint.cjs` (exists; returns flat-config array incl. TS parser).
- Produces: no API changes. `generate-seed.ts` behavior change: trailing-slash-tolerant URL join.

- [ ] **Step 1: Failing test — trailing-slash URL join.** In `tooling/generate-seed.test.ts` add (using the existing injected-fetch test seam):

```ts
it('joins baseUrl and CONTENT_PATH without a double slash when baseUrl has a trailing slash', async () => {
  const seen: string[] = [];
  const fetchFn = async (url: string) => { seen.push(url); return okResponse(validPayload); };
  await generateSeed({ baseUrl: 'https://content.example.com/', fetchFn, outPath });
  expect(seen).toEqual(['https://content.example.com/v1/content']);
});
```

- [ ] **Step 2: Run → FAIL** (`pnpm --filter @wordfall/tooling test`) — expect received URL `...com//v1/content`.
- [ ] **Step 3: Fix the join** in `tooling/generate-seed.ts:64`:

```ts
const url = `${baseUrl.replace(/\/+$/, '')}${CONTENT_PATH}`;
```

- [ ] **Step 4: Run → PASS.**
- [ ] **Step 5: Wire tooling into the shared eslint factory.** Replace `tooling/eslint.config.cjs` body with:

```js
'use strict';
const { createConfig } = require('@wordfall/config/eslint.cjs');
// No src/ dir here, so no boundary denyGroups — the factory still brings
// global ignores + the TypeScript parser so .ts tooling files are linted.
module.exports = createConfig();
```

Verify RED→GREEN for the config itself: temporarily add `const x: string = 1;` to `payload-budget.ts`, run `pnpm --filter @wordfall/tooling lint` — before the change eslint skipped .ts files entirely; after, expect a parse-clean lint run (the type error is tsc's job — lint must simply not crash and must now include .ts files; verify with `pnpm --filter @wordfall/tooling exec eslint --debug payload-budget.ts 2>&1 | grep -c "Parsing"` ≥ 1). Revert the temporary line.

- [ ] **Step 6: Recursive tsconfig include.** In `tooling/tsconfig.json` change `"include": ["*.ts"]` → `"include": ["**/*.ts"]`. Run `pnpm --filter @wordfall/tooling typecheck` — PASS (no new files yet, proves nothing breaks; J4's `tooling/k6/` will rely on it).
- [ ] **Step 7: Barrel node-import smoke test.** Create `packages/content-client/test/barrel-import.test.ts`:

```ts
// Plain node environment — proves the package entry point is importable
// outside jsdom/bundlers (regression guard for module-level platform leaks).
import * as barrel from '../src/index';
import { describe, expect, it } from 'vitest';

describe('content-client barrel', () => {
  it('imports under plain node and exposes the public surface', () => {
    expect(typeof barrel.parseSnapshot).toBe('function');
    expect(typeof barrel.ApiContentRepository).toBe('function');
    expect(typeof barrel.MemorySnapshotStore).toBe('function');
  });
});
```

Run `pnpm --filter @wordfall/content-client test` → PASS.

- [ ] **Step 8: Write the ADR.** Create `docs/adr/0001-internal-packages.md`:

```markdown
# ADR 0001: Internal packages ship raw TypeScript

Date: 2026-07-18 · Status: accepted

## Decision
Workspace packages export raw TS (`"." : "./src/index.ts"`); nothing pre-builds.
- Vite (web) and Metro (mobile) consume TS sources natively.
- Next.js apps list every consumed workspace package in `transpilePackages`.
- Node-run tooling executes via `tsx` (Node's `--experimental-strip-types`
  rejects the extensionless relative imports our packages use — documented
  in tooling/generate-seed.ts).
- turbo's `build` task stays vestigial until an app needs artifacts.

## Consequences
New apps must remember `transpilePackages` (enforced by example in apps/cms).
CI never runs `tsc --emit`; typecheck is `--noEmit` everywhere. If a package
ever needs publishing outside the workspace, revisit with tsup + exports maps.
```

- [ ] **Step 9: Root gate + commit.** `pnpm turbo lint typecheck test` → 24/24. Commit: `chore(tooling): adopt shared eslint factory, recursive tsconfig, url-join fix; add barrel smoke test and ADR 0001`

---

## Task D1a: Content schema 1.1 — approved length caps

**Files:**
- Modify: `packages/content-schema/src/schema.ts`, `packages/content-schema/fixtures/valid.json`, `fixtures/future-minor.json`, `fixtures/future-major.json`, `packages/content-schema/test/schema.test.ts`

**Interfaces:**
- Produces: same exports; tightened validation. Downstream (D2) emits `schemaVersion: "1.1"`. No type shape changes (`z.infer` output identical).

- [ ] **Step 1: Failing tests** (mutate a `structuredClone` of the valid fixture per case):

```ts
it('rejects category id over 64 chars', ...);         // id: 'x'.repeat(65) → null
it('rejects word id / categoryId over 64 chars', ...);
it('rejects emoji over 16 chars', ...);
it('rejects locale over 35 chars', ...);
it('rejects non-ISO publishedAt', ...);                // '2026-07-17T10:00Z' (no seconds) → null
it('rejects more than 200 categories', ...);           // 201 cloned categories → null
it('rejects more than 20000 words', ...);              // 20001 cloned words → null
it('still accepts future minor versions after 1.1 tightening', ...); // future-minor fixture stays parseable
```

- [ ] **Step 2: Run → FAIL** (all caps currently absent; note the `publishedAt` test also fails only after fixtures are fixed — order: write tests, then Step 3 makes them meaningful).
- [ ] **Step 3: Tighten the schema** in `src/schema.ts`:

```ts
export const categorySchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(40),
  emoji: z.string().min(1).max(16),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  order: z.number().int(),
  enabled: z.boolean(),
  locale: z.string().max(35).default('en'),
});
// wordSchema: id and categoryId gain .max(64); text/hint/difficulty unchanged.
// contentSnapshotSchema:
//   publishedAt: z.string().datetime(),
//   categories: z.array(categorySchema).max(200),
//   words: z.array(wordSchema).max(20000),
```

- [ ] **Step 4: Fix fixtures.** `valid.json` / `future-minor.json` / `future-major.json`: `publishedAt` → strict ISO with seconds (e.g. `"2026-07-17T10:00:00Z"`). No other fixture edits (missing-fields/truncated untouched).
- [ ] **Step 5: Run → PASS**, then the ROOT gate (`pnpm turbo lint typecheck test`) — content-client + game-hooks suites must stay green untouched, proving pure tightening (their fixtures already use strict-ISO timestamps).
- [ ] **Step 6: Commit:** `feat(schema): 1.1 length caps and strict publishedAt per approved amendment`

---

## Task D1: apps/cms scaffold, Drizzle schema, auth guards

**Files:**
- Create: `apps/cms/package.json`, `apps/cms/next.config.ts`, `apps/cms/tsconfig.json`, `apps/cms/eslint.config.cjs`, `apps/cms/vitest.config.ts`, `apps/cms/app/health/route.ts`, `apps/cms/drizzle.config.ts`, `apps/cms/drizzle/schema.ts`, generated `apps/cms/drizzle/migrations/*`, `apps/cms/src/server/session.ts`, `apps/cms/src/server/guards.ts`, `apps/cms/src/server/db.ts`, `apps/cms/test/guards.test.ts`, `apps/cms/test/db.test.ts`, `apps/cms/test/helpers/pglite.ts`
- Modify: root `pnpm-workspace.yaml` already covers `apps/*`; `turbo.json` unchanged (lint/typecheck/test are inherited tasks).

**Interfaces:**
- Consumes: `@wordfall/content-schema` (types only here).
- Produces (used by D2/D3):
  - `Session { userId: string; email: string; role: 'editor' | 'publisher' | 'admin'; sso: boolean }`, `getSession(): Promise<Session | null>` (stub returns `null` until E1).
  - `HttpError extends Error { status: number }`; `requireSession(session: Session | null): Session` (throws 401 if null or `!sso`); `requireRole(session: Session | null, role: 'editor' | 'publisher' | 'admin'): Session` (401 via requireSession, then 403 if rank below; rank order editor < publisher < admin).
  - `Db` (drizzle instance type), `createDb(client)` accepting a PGlite or postgres-js client.
  - `createTestDb(): Promise<Db>` in test helper — fresh PGlite with all migrations applied.
  - Drizzle tables: `categories(id text pk, name, slug, emoji, color, sortOrder int, enabled bool, locale)`, `words(id text pk, categoryId fk, text, hint, difficulty, enabled bool)`, `changesets(id serial pk, status text $draft|in_review|published$, author, createdAt)`, `changesetItems(changesetId fk, entity, entityId, patch jsonb)`, `publishes(contentVersion serial pk, changesetId fk, payload jsonb, payloadSha text, publishedBy, publishedAt)`, `auditLog(id serial, actor, action, entity, before jsonb, after jsonb, at)`, `profiles(userId text pk, role)`.

- [ ] **Step 1: Scaffold the app manually** (no create-next-app; only server surface). `apps/cms/package.json`: name `@wordfall/cms`, private, type module, scripts `{ dev: "next dev", lint: "eslint .", typecheck: "tsc --noEmit", test: "vitest run" }`; deps: `next`, `react`, `react-dom`, `drizzle-orm`, `postgres`, `@wordfall/content-schema: workspace:*`; devDeps: `@wordfall/config: workspace:*`, `drizzle-kit`, `@electric-sql/pglite`, `vitest`, `@types/node`, `@types/react`, `typescript`. `next.config.ts`: `transpilePackages: ['@wordfall/content-schema']` (extend as D2/D3 import more). `eslint.config.cjs`: `module.exports = [...createAppConfig(), ...createConfig({ denyGroups: [{ group: ['@wordfall/game-hooks', 'react-native'], message: 'cms is a server app; it may not import client view-models or RN.' }] })];`. `vitest.config.ts`: mergeConfig over `@wordfall/config` shared config, `test.include: ['test/**/*.test.ts']`, node environment. `app/health/route.ts`: `export function GET() { return Response.json({ ok: true }); }` (gives Next a route; smoke target for CP1).
- [ ] **Step 2: Verify the app joins the monorepo gate.** `pnpm install`, then `pnpm turbo lint typecheck --filter=@wordfall/cms` → green (no tests yet).
- [ ] **Step 3: Drizzle schema.** Write `drizzle/schema.ts` with the seven tables above using `pgTable` from `drizzle-orm/pg-core` (text/integer/boolean/jsonb/timestamp/serial; fks via `.references()`). `drizzle.config.ts`: `{ schema: './drizzle/schema.ts', out: './drizzle/migrations', dialect: 'postgresql', dbCredentials: { url: process.env.DATABASE_URL ?? 'postgres://localhost/wordfall_dev' } }`.
- [ ] **Step 4: Generate migrations:** `pnpm --filter @wordfall/cms exec drizzle-kit generate` → commit the generated SQL untouched.
- [ ] **Step 5: Failing DB round-trip test.** `test/helpers/pglite.ts`: `createTestDb()` = `new PGlite()` → `drizzle(client)` → apply migrations via `migrate` from `drizzle-orm/pglite/migrator` (folder `./drizzle/migrations`). `test/db.test.ts`:

```ts
it('applies migrations and round-trips a category + word', ...);   // insert, select, fk works
it('auto-increments publishes.contentVersion as a serial', ...);   // two inserts → versions n, n+1
it('rejects a word whose categoryId has no category row', ...);    // fk violation throws
```

- [ ] **Step 6: Run → FAIL (module not found) → implement `src/server/db.ts` (`createDb`) → PASS.**
- [ ] **Step 7: Failing guard tests** per master plan D1:

```ts
it('rejects unauthenticated (null session) with 401', ...);        // requireSession(null) throws HttpError 401
it('rejects non-SSO sessions with 401', ...);                      // { ...session, sso: false } → 401
it('editor cannot publish: requireRole(editor, "publisher") → 403', ...);
it('publisher passes requireRole publisher; admin passes everything', ...);
```

- [ ] **Step 8: Run → FAIL → implement `session.ts` (type + env-gated stub `getSession()` returning null; E1 replaces with Auth.js) and `guards.ts` → PASS.**
- [ ] **Step 9: Root gate → commit:** `feat(cms): app scaffold, drizzle schema with migrations, role guards`

---

## Task D2: Materializer

**Files:**
- Create: `apps/cms/src/server/materialize.ts`, `apps/cms/test/materialize.test.ts`
- Modify: `tooling/package.json` (add `"exports": { "./payload-budget": "./payload-budget.ts" }`), `apps/cms/package.json` (+ dep `@wordfall/tooling: workspace:*`), `apps/cms/next.config.ts` (transpilePackages += `@wordfall/tooling`)

**Interfaces:**
- Consumes: `parseSnapshot`, `ContentSnapshot` from `@wordfall/content-schema`; `checkBudget, BUDGET_BYTES` from `@wordfall/tooling/payload-budget`; D1 table row types (`typeof categories.$inferSelect` etc.).
- Produces: `SCHEMA_VERSION = '1.1'`; `MaterializeError extends Error { reason: 'schema' | 'budget' }`; `materialize(input: { categories: CategoryRow[]; words: WordRow[]; config: { maxWrong: number; minSupportedSchema: string; killSwitch: boolean }; contentVersion: number; publishedAt: string }, opts?: { budgetBytes?: number }): { snapshot: ContentSnapshot; body: string; sha256: string }` — `body` is stable-key-order JSON, `sha256` full hex digest.

- [ ] **Step 1: Failing tests:**

```ts
it('materializes rows into a snapshot that parseSnapshot accepts', ...);
it('includes disabled categories and words in the payload', ...);      // clients filter, payload is source of truth
it('is deterministic: same rows in different order → identical body and sha', ...); // sort categories by sortOrder, words by (categoryId,id); stableStringify sorts keys
it('maps sortOrder → order and snake-case rows → payload field names exactly', ...);
it('throws MaterializeError("schema") when a row violates the 1.1 schema', ...);   // e.g. word text 'A ' from a hand-tampered row
it('throws MaterializeError("budget") when body gzips over the limit', ...);       // opts.budgetBytes: 1024 with a large fixture
it('stamps schemaVersion 1.1, contentVersion and publishedAt from input', ...);
```

- [ ] **Step 2: Run → FAIL.**
- [ ] **Step 3: Implement.** `stableStringify` (recursive, `Object.keys(v).sort()`); build payload object; `parseSnapshot(payload)` → null ⇒ `MaterializeError('schema')`; `gzipSync(Buffer.from(body))` length through `checkBudget(bytes, opts?.budgetBytes)` ⇒ over ⇒ `MaterializeError('budget')`; `createHash('sha256').update(body).digest('hex')`.
- [ ] **Step 4: Run → PASS. Root gate → commit:** `feat(cms): deterministic materializer validated by client parseSnapshot`

---

## Task D3: /v1/content route, publish + rollback, deploy artifacts

**Files:**
- Create: `apps/cms/src/server/publish.ts`, `apps/cms/app/v1/content/route.ts`, `apps/cms/test/publish.test.ts`, `apps/cms/test/content-route.test.ts`, `apps/cms/railway.json`, `docs/runbook-content-service.md`, `tooling/smoke-content-service.ts`

**Interfaces:**
- Consumes: D1 `Db`/tables/guards, D2 `materialize`.
- Produces:
  - `PurgeClient = (path: string) => Promise<void>`.
  - `publishChangeset(db: Db, session: Session | null, changesetId: number, deps: { purge: PurgeClient; now?: () => Date }): Promise<{ contentVersion: number; etag: string }>` — publisher-guarded; single transaction: read current categories/words + config → next version = max(publishes.contentVersion)+1 (or 1) → `materialize` → insert `publishes` row (payload jsonb = snapshot, payloadSha, publishedBy, publishedAt) + mark changeset published + `audit_log` row → after commit, `purge('/v1/content')`. Scope note (spec §D3): changeset-item PATCH APPLICATION is Workstream E6; here the changeset row is the publish trigger/audit anchor and current table state is what materializes. Validation gates = 1.1 schema + budget (via materialize); `validateChangeset()` arrives in E5 and slots in front.
  - `rollbackTo(db, session, version, deps)` — reads publishes row K, re-stamps `contentVersion: N+1` + fresh `publishedAt`, re-serializes via `materialize`'s serializer path (NOT byte-copy: the embedded contentVersion changes), inserts as new row, audit row `action: 'rollback'`, purge.
  - `GET /v1/content` route handler: latest publishes row → 404 JSON if none → else body = stable serialization stored at publish time (store the exact `body` text in a `payload_body text` column added to `publishes` in this task's migration — serving must be byte-identical to what was sha'd) → headers `ETag: "v<version>-<sha8>"`, `Cache-Control: public, max-age=300`, `Content-Type: application/json`; `If-None-Match` equal → `304` empty body, same ETag.

- [ ] **Step 1: Migration for `payload_body`.** Add `payloadBody: text('payload_body').notNull()` to `publishes` in `drizzle/schema.ts`; `drizzle-kit generate`; commit-in-task.
- [ ] **Step 2: Failing publish/rollback tests** (PGlite + `const purged: string[] = []` fake):

```ts
it('publisher publishes: publishes row inserted with version 1, sha matches body, purge called once with /v1/content', ...);
it('editor publish attempt → HttpError 403, nothing inserted, no purge', ...);
it('null / non-sso session → 401', ...);
it('schema-invalid table state → MaterializeError, transaction rolled back, no publishes row, no purge', ...);
it('second publish increments contentVersion to 2', ...);
it('rollbackTo(1) after v2: new row v3, payload content equals v1 except contentVersion=3 and publishedAt fresh, audit action rollback', ...);
it('every publish and rollback writes an audit_log row with actor and action', ...);
```

- [ ] **Step 3: Run → FAIL → implement `publish.ts` → PASS.**
- [ ] **Step 4: Failing route tests** (invoke the exported `GET` with a `Request`; inject db via the route module's `createHandler(db)` factory — route.ts exports `GET = createHandler(defaultDb)` and the factory for tests):

```ts
it('200: body is the stored payload_body byte-for-byte; ETag v<N>-<sha8>; Cache-Control public, max-age=300', ...);
it('304 on matching If-None-Match with empty body and same ETag', ...);
it('200 with new ETag after a second publish (etag changes ⇒ CDN busts)', ...);
it('404 JSON when nothing has been published', ...);
```

- [ ] **Step 5: Run → FAIL → implement `app/v1/content/route.ts` → PASS.**
- [ ] **Step 6: Deploy artifacts (no cloud calls).** `railway.json` (build: `pnpm install && pnpm --filter @wordfall/cms exec next build`, start: `next start`, healthcheck `/health`). `docs/runbook-content-service.md`: exact CP1 steps — Neon project + `staging` branch, capture `DATABASE_URL`; Railway service from repo root with env vars (`DATABASE_URL`, `AUTH_SECRET` placeholder, `CANARY_TOKEN`); run migrations (`drizzle-kit migrate` against staging); Cloudflare proxy in front with cache respecting origin headers + purge API token scoped to the zone; env-var NAME manifest (no values). `tooling/smoke-content-service.ts` (tsx-run, `SMOKE_BASE_URL` env): GET `/v1/content` → assert 200, ETag matches `/^"v\d+-[0-9a-f]{8}"$/`, `max-age=300`; repeat with `If-None-Match` → assert 304; exit 1 on any failure. Unit-test the assertion helper with an injected fetch (3 cases: pass, bad etag shape, no-304).
- [ ] **Step 7: Root gate → commit:** `feat(cms): content endpoint with etag/304, transactional publish and rollback, deploy runbook`

> **CP1 — MANUAL CHECKPOINT (stakeholder):** provision Neon/Railway/Cloudflare per `docs/runbook-content-service.md`, seed one publish (runbook includes a one-off `tooling/publish-staging.ts` invocation documented there), then run `SMOKE_BASE_URL=https://<staging> pnpm exec tsx tooling/smoke-content-service.ts`. Execution of D4's *workflow enablement* (CP2) blocks on this; D4's *code* does not.

---

## Task D4: Publish canary

**Files:**
- Create: `tooling/canary.ts`, `tooling/canary.test.ts`, `apps/cms/app/api/canary/publish/route.ts`, `apps/cms/app/api/canary/rollback/route.ts`, `apps/cms/test/canary-routes.test.ts`, `.github/workflows/canary.yml`

**Interfaces:**
- Consumes: D3 `publishChangeset`/`rollbackTo`; §3.5 ETag semantics.
- Produces:
  - `runCanary(deps: { baseUrl: string; triggerPublish: () => Promise<number>; triggerRollback: (publishedVersion: number) => Promise<void>; fetchFn: typeof fetch; now: () => number; sleep: (ms: number) => Promise<void>; timeoutMs?: number; pollIntervalMs?: number }): Promise<{ ok: boolean; elapsedMs: number; observedVersion: number | null }>` — publish, poll `${baseUrl}/v1/content` until payload `contentVersion >= returned version` or timeout (default 300 000 ms, poll 10 000 ms), ALWAYS attempt rollback (even on timeout/throw) by calling `triggerRollback` with the version `triggerPublish` returned (`-1` if `triggerPublish` itself threw), ok = observed within timeout. *(amended 2026-07-18, stakeholder-approved: conditional rollback)*
  - Canary API routes: `POST /api/canary/publish` and `POST /api/canary/rollback`, guarded by `Authorization: Bearer <CANARY_TOKEN>` (constant-time compare via `timingSafeEqual`; 401 otherwise). Publish route touches ONLY the reserved disabled category `id: 'canary'` (bumps its single word's hint to an ISO timestamp) then calls `publishChangeset` with a system session `{ role: 'publisher', sso: true, userId: 'canary' }`; rollback route takes a JSON body `{ ifLatestIs: number }` and only rolls back conditionally — if the current latest `publishes.contentVersion` still equals `ifLatestIs` (nothing published since the canary's own publish), it calls `rollbackTo(ifLatestIs - 1)` and returns `{ contentVersion }`; otherwise a real publish (editor or a concurrent canary run) has already superseded the canary's invisible, `enabled:false` content, so it returns `{ skipped: true }` and calls `rollbackTo` NOT at all — a positional `rollbackTo(latest-1)` could otherwise revert that concurrent publish. `409` is reserved for the equal-but-fewer-than-2-publishes case; a missing/invalid body is `400`. This is the documented, token-scoped mechanized publish path the workflow uses — server actions are not externally callable. *(amended 2026-07-18, stakeholder-approved: conditional rollback)*

- [ ] **Step 1: Failing `runCanary` tests** (injected fetch/now/sleep, virtual clock):

```ts
it('happy path: version observable on 2nd poll → ok, elapsedMs from injected clock, rollback called', ...);
it('propagation slower than timeoutMs → ok:false, rollback still called', ...);
it('publish trigger throws → ok:false, rollback attempted, never rejects', ...);
it('poll fetch that throws is retried until timeout, not fatal', ...);
```

- [ ] **Step 2: Run → FAIL → implement → PASS.**
- [ ] **Step 3: Failing canary-route tests** (PGlite; seeded canary category + word + publisher profile):

```ts
it('rejects missing/wrong bearer token with 401 and does nothing', ...);
it('publish route bumps only the canary word hint and returns new contentVersion', ...);
it('rollback route republishes previous content as N+1', ...);
```

- [ ] **Step 4: Run → FAIL → implement routes → PASS.**
- [ ] **Step 5: Workflow.** `.github/workflows/canary.yml`: `schedule: cron '17 * * * *'` + `workflow_dispatch`; single job: checkout, pnpm setup (reuse ci.yml's pattern), `pnpm exec tsx tooling/canary.ts` with env `CANARY_BASE_URL`, `CANARY_TOKEN` from repo secrets; the CLI wrapper in `canary.ts` wires real fetch/Date/sleep and exits nonzero on `ok:false` (GitHub failure notification = alert; richer alerting is I2).
- [ ] **Step 6: Root gate → commit:** `feat(canary): continuously enforced ≤5-minute publish latency probe`

> **CP2 — MANUAL CHECKPOINT (stakeholder):** after CP1 is green — set repo secrets `CANARY_BASE_URL`, `CANARY_TOKEN`, enable the workflow, observe one green run (Actions tab). This arms the PRD ≤5-min promise continuously and is the scripted core of the M4 live-ops drill.

---

## Execution handoff

Execute D0 → D1a → D1 → D2 → D3 → (CP1 stakeholder) → D4 → (CP2 stakeholder). D4's code tasks don't block on CP1; only CP2 does. After D4, Workstream E (CMS UI) expands at M2 start per the master plan.

## Self-review record

- **Spec coverage:** every spec section maps to a task (D0→hygiene+ADR; D1a→caps; D1→scaffold/schema/guards; D2→materializer; D3→endpoint+publish+rollback+runbook+smoke; D4→canary; CP1/CP2 as checkpoints, not tasks). PGlite decision embedded in D1 Step 5; delegation boundary (E5/E6) stated in D3 interfaces.
- **Placeholder scan:** no TBDs; every code step names exact signatures, files, and expected failures; compact `it(...)` sketches follow the master plan's house style with behavior + assertions named.
- **Type consistency:** `Session`/`HttpError`/`requireRole` (D1) match D3/D4 consumers; `materialize` return `{ snapshot, body, sha256 }` (D2) matches D3's `payload_body`/sha usage; `runCanary` deps match the routes D4 creates; `payloadBody` column added in D3 Step 1 before the route that reads it.
