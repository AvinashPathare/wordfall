# Runbook: Content Service (Workstream D) — Staging Go-Live (CP1)

Status: manual, stakeholder-executed checkpoint. Nothing in this document is
run by any build task — Task D3 ships the code and this runbook; a human with
cloud credentials executes the steps below (plan Task D3 / spec §CP1).

No secret **values** appear in this file, ever — only env-var **names**. Every
value lives exclusively in the relevant platform's env-var store (Neon,
Railway, Cloudflare, GitHub Actions secrets for D4/CP2). If a value for one of
these ever needs to change, rotate it at the source and update the deployment
env — never commit it here or anywhere else in the repo.

## 1. Provision Neon (Postgres)

1. Create (or reuse) the `wordfall` Neon project.
2. Create a branch named `staging` off the project's default branch.
3. From the Neon console, copy the `staging` branch's connection string
   (pooled connection recommended for the app; direct connection is fine for
   the one-off migration/seed steps below). This is the value for
   `DATABASE_URL` — paste it only into Railway's env var UI (step 2) and your
   local shell for the one-off steps in this runbook; never into a file that
   gets committed.

## 2. Provision Railway (hosting)

1. Create a new Railway service from this repository, with the service's
   **Root Directory** setting = `apps/cms` (not the monorepo root). Railway
   discovers `railway.json` inside that root directory, so it reads
   `apps/cms/railway.json` and drives the build/deploy config from it:
   - `build.buildCommand`: `pnpm install && pnpm --filter @wordfall/cms exec next build`
   - `deploy.startCommand`: `next start`
   - `deploy.healthcheckPath`: `/health` (served by `apps/cms/app/health/route.ts`)
2. Both commands work correctly with cwd = `apps/cms`: `pnpm install` and
   `pnpm --filter @wordfall/cms exec next build` each resolve the monorepo
   workspace root themselves (pnpm walks up from cwd looking for
   `pnpm-workspace.yaml`, so it finds and installs/builds the whole workspace
   regardless of which subdirectory it was invoked from) — and because cwd is
   `apps/cms`, the subsequent bare `next start` correctly resolves against
   `apps/cms/.next`, the build output the `buildCommand` above just produced.
3. Set the service's environment variables (**names** only — see the full
   manifest in §5; do not paste real values into any repo file):
   - `DATABASE_URL` — the Neon `staging` branch connection string from §1.
   - `AUTH_SECRET` — placeholder for now; Auth.js SSO is wired for real in
     Workstream E1. Generate a random secret (e.g. `openssl rand -base64 32`)
     and store it directly in Railway.
   - `CANARY_TOKEN` — bearer token the D4 canary uses to call the
     `/api/canary/publish` and `/api/canary/rollback` routes. Generate a
     random token (e.g. `openssl rand -hex 32`) and store it directly in
     Railway; the same value is later set as a GitHub Actions secret at CP2.
4. Deploy. Confirm `GET https://<staging-host>/health` returns `{ "ok": true }`.

## 3. Run migrations against staging

From a machine with the Neon `staging` `DATABASE_URL` available locally
(exported, never committed):

```sh
DATABASE_URL="<staging connection string>" pnpm --filter @wordfall/cms exec drizzle-kit migrate
```

This applies every migration under `apps/cms/drizzle/migrations` (currently
`0000_curvy_titanium_man.sql` and `0001_add_payload_body.sql`) to the fresh
`staging` branch. Confirm the seven tables exist (`categories`, `words`,
`changesets`, `changeset_items`, `publishes`, `audit_log`, `profiles`) via the
Neon console's table browser or `psql`.

## 4. Seed one publish

`GET /v1/content` 404s until at least one row exists in `publishes` — the
route only ever serves the latest immutable row. Workstream E's CMS UI (which
would normally drive this) doesn't exist yet, so for CP1 seed content and
trigger one publish with a short one-off script run locally against the
staging `DATABASE_URL` (do not commit this script; it's illustrative only —
adjust the category/word fixture to taste):

```ts
// one-off, run locally: DATABASE_URL="<staging>" pnpm exec tsx -e "$(cat script.ts)"
import postgres from 'postgres';
import { createDb } from './apps/cms/src/server/db';
import { categories, changesets, words } from './apps/cms/drizzle/schema';
import { publishChangeset } from './apps/cms/src/server/publish';

const sql = postgres(process.env.DATABASE_URL!);
const db = createDb(sql);

await db.insert(categories).values({
  id: 'animals', name: 'Animals', slug: 'animals', emoji: '🐶',
  color: '#20132B', sortOrder: 0, enabled: true, locale: 'en',
});
await db.insert(words).values({
  id: 'dog', categoryId: 'animals', text: 'DOG', hint: 'A loyal pet',
  difficulty: 'easy', enabled: true,
});
const [changeset] = await db.insert(changesets).values({ author: 'staging-seed@wordfall' }).returning();

const session = { userId: 'staging-seed', email: 'staging-seed@wordfall', role: 'publisher' as const, sso: true };
const result = await publishChangeset(db, session, changeset!.id, {
  purge: async () => {}, // no CDN yet at this point in the runbook — §5 wires Cloudflare after this step
});
console.log('published', result);
await sql.end();
```

Confirm `GET https://<staging-host>/v1/content` now returns `200` with an
`ETag` and the seeded snapshot.

## 5. Provision Cloudflare (CDN)

1. Point a Cloudflare zone/subdomain at the Railway service as origin (proxy
   enabled — orange-clouded).
2. Cloudflare's cache MUST respect origin cache headers rather than override
   them: set the zone's caching level so `Cache-Control: public, max-age=300`
   (emitted by `GET /v1/content`) governs edge TTL — do not set a conflicting
   Cloudflare Cache Rule that pins its own TTL for this path.
3. Create a Cloudflare API token scoped **only** to this zone's cache-purge
   permission (Zone → Cache Purge → Purge, restricted to the `wordfall` zone
   — not an account-wide token). This is the token a future purge client
   (wired when the CDN exists — D4/I-series) uses to call Cloudflare's
   `POST /zones/{zone_id}/purge_cache` for `/v1/content` after each publish.
   Store it wherever that client's deployment env lives; its name is in the
   manifest below for planning purposes even though no code reads it yet.

## 6. Run the smoke script

Once steps 1–5 are done and at least one publish exists (§4):

```sh
SMOKE_BASE_URL=https://<staging-host> pnpm exec tsx tooling/smoke-content-service.ts
```

Asserts, against the live staging URL: `200` with an `ETag` matching
`^"v\d+-[0-9a-f]{8}"$`, `Cache-Control` containing `max-age=300`, and a `304`
on replay with `If-None-Match`. Exits non-zero on any failure — treat a
non-zero exit as "staging is not ready," not as something to route around.

## 7. Env-var name manifest (names only — no values, ever)

| Name | Where it lives | Set in this runbook's step |
| --- | --- | --- |
| `DATABASE_URL` | Railway service env | §2 (from Neon, §1) |
| `AUTH_SECRET` | Railway service env | §2 (placeholder until E1) |
| `CANARY_TOKEN` | Railway service env + GitHub Actions secret (CP2) | §2 |
| `CLOUDFLARE_ZONE_ID` | Wherever the purge client's deployment env lives (D4/I-series) | §5 |
| `CLOUDFLARE_PURGE_TOKEN` | Wherever the purge client's deployment env lives (D4/I-series) | §5 |
| `SMOKE_BASE_URL` | Operator's local shell only (not a deployed service's env) | §6 |

## Rollback

If a bad publish reaches staging, use `rollbackTo` (same transactional path
as publish — see `apps/cms/src/server/publish.ts`) rather than editing the
`publishes` table by hand: it re-materializes a prior immutable version as a
new version, never rewinds the `contentVersion` pointer (§3.5). There is no
CMS UI yet (Workstream E), so until then a rollback is invoked the same way
§4 seeds a publish — a short local script calling `rollbackTo(db, session,
version, { purge })` against the staging `DATABASE_URL`.
