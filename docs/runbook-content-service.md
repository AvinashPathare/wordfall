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
   **Root Directory** setting = `/` (the monorepo root — **not** `apps/cms`).
   Root Directory scopes the entire build context Railway hands to Nixpacks;
   pointing it at `apps/cms` cuts that context off from `pnpm-workspace.yaml`
   and `packages/*`/`tooling`, so any `workspace:*` install (every internal
   package this app depends on) fails.
2. Because Root Directory is the monorepo root, `railway.json` no longer sits
   next to it — set the service's **Config File Path** (Railway's
   config-as-code setting) to `apps/cms/railway.json` so Railway still reads
   that file's build/deploy config:
   - `build.buildCommand`: `pnpm install --frozen-lockfile && pnpm --filter @wordfall/cms exec next build`
   - `deploy.startCommand`: `pnpm --filter @wordfall/cms exec next start`
   - `deploy.healthcheckPath`: `/health` (served by `apps/cms/app/health/route.ts`)
   Both commands now run with cwd = the repo root, so they explicitly scope
   to `@wordfall/cms` via `pnpm --filter` rather than relying on cwd already
   being `apps/cms` (the old, broken assumption) to pick the right package.
3. Set the service's environment variables (**names** only — see the full
   manifest in §7; do not paste real values into any repo file):
   - `DATABASE_URL` — the Neon `staging` branch connection string from §1.
   - `AUTH_SECRET` — placeholder for now; Auth.js SSO is wired for real in
     Workstream E1. Generate a random secret (e.g. `openssl rand -base64 32`)
     and store it directly in Railway.
   - `CANARY_TOKEN` — bearer token the D4 canary uses to call the
     `/api/canary/publish` and `/api/canary/rollback` routes. Generate a
     random token (e.g. `openssl rand -hex 32`) and store it directly in
     Railway; the same value is later set as a GitHub Actions secret at CP2.
4. Deploy. Confirm `GET https://<staging-host>/health` returns `{ "ok": true }`.

   **Contingency:** if the build fails unable to find `pnpm-workspace.yaml`
   (or any `workspace:*` package fails to resolve), the Root Directory is
   wrongly set to a subdirectory (e.g. `apps/cms`) instead of the repo root —
   fix step 1 above.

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
would normally drive this) doesn't exist yet, so for CP1 a checked-in script
(`apps/cms/scripts/seed-publish.ts`) seeds one minimal starter category+word
(category seeded disabled — a one-word category would otherwise trip the
pack-size gate; enable it after adding ≥5 words) — only when `categories` is
empty; an editor's real content, or a prior run of this same script, is left
untouched — and publishes it through the real `publishChangeset` path (§3.5 /
D3), exactly the same call an editor's publish flow makes:

```sh
DATABASE_URL="<staging connection string>" pnpm --filter @wordfall/cms exec tsx scripts/seed-publish.ts
```

Idempotent seeding, non-idempotent publishing: re-running this script never
duplicates the seed category/word rows, but it DOES create a new `publishes`
row/contentVersion every time it runs (the same thing re-running an editor's
publish action would do) — CP1 only needs "at least one publish exists," not
"exactly one, ever." The script calls `seedPublish` with a no-op `purge` —
there is no CDN purge client wired at this point in the runbook (see the CDN
purge note in §5).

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
4. Disable on-the-fly recompression (or enable "respect strong ETags") for
   the `/v1/content` path. Cloudflare may otherwise rewrite the origin's
   strong ETag to a weak one (`W/"..."`) when it recompresses the response,
   which is harmless for `tooling/smoke-content-service.ts` (its ETag-shape
   check tolerates an optional `W/` prefix) but breaks conditional requests
   if the edge itself ever compares ETags loosely — keep this path exempt so
   304s stay correct end-to-end.

**CDN purge note (CP1/CP2 caveat):** the purge client wired through
`PublishDeps.purge` is a committed no-op (`defaultPurge` in the content/canary
routes) until the I-series Cloudflare purge task ("I1/I2 — Cloudflare purge
client + publish retry idempotency + publishes retention") wires the real
one. Consequence today: after CP1, cache expiry (`max-age=300`, step 2 above)
is the ONLY propagation mechanism — worst case, a publish takes up to
`300s + poll interval` to become observable at the edge. That's still inside
the 5-minute canary budget, but with zero headroom. CP2 green proves
end-to-end publish→observe latency under cache-expiry semantics, NOT purge
semantics — don't read it as proof the purge path works, because there isn't
one yet.

## 6. Run the smoke script

Once steps 1–5 are done and at least one publish exists (§4):

```sh
SMOKE_BASE_URL=https://<staging-host> pnpm exec tsx tooling/smoke-content-service.ts
```

Asserts, against the live staging URL: `200` with an `ETag` matching
`^(W\/)?"v\d+-[0-9a-f]{8}"$` (the leading `W/` is tolerated — see the
Cloudflare recompression note in §5 — the origin's own comparison is
unaffected), `Cache-Control` containing `max-age=300`, and a `304` on replay
with `If-None-Match` echoing back exactly the ETag received. Exits non-zero
on any failure — treat a non-zero exit as "staging is not ready," not as
something to route around.

## 7. Env-var name manifest (names only — no values, ever)

| Name | Where it lives | Set in this runbook's step |
| --- | --- | --- |
| `DATABASE_URL` | Railway service env | §2 (from Neon, §1) |
| `AUTH_SECRET` | Railway service env | §2 (real Auth.js v5 JWT signing secret since E1 — see §9) |
| `AUTH_GOOGLE_ID` | Railway service env | §9 (CP3) |
| `AUTH_GOOGLE_SECRET` | Railway service env | §9 (CP3) |
| `AUTH_DEV_LOGIN` | Never set on a deployed service — local/CI/e2e only (§9) | — |
| `ADMIN_EMAILS` | Railway service env | §9 (CP3) |
| `CANARY_TOKEN` | Railway service env + GitHub Actions secret (CP2) | §2 |
| `CLOUDFLARE_ZONE_ID` | Wherever the purge client's deployment env lives (D4/I-series) | §5 |
| `CLOUDFLARE_PURGE_TOKEN` | Wherever the purge client's deployment env lives (D4/I-series) | §5 |
| `SMOKE_BASE_URL` | Operator's local shell only (not a deployed service's env) | §6 |
| `CANARY_BASE_URL` | GitHub Actions repo secret | §8 (CP2) |

## 8. CP2 note (canary armed)

Once CP1 (§1–§6) is green, CP2 is: set the `CANARY_BASE_URL` (the staging
host from §2, e.g. `https://<staging-host>`) and `CANARY_TOKEN` (§2, step 3)
repo secrets in GitHub Actions, then confirm one green run of the
already-shipped `.github/workflows/canary.yml` (Actions tab) — the workflow
itself needs no code change; enabling it is purely a secrets/stakeholder
action (plan Task D4). `CANARY_BASE_URL` is read only by
`tooling/canary.ts`'s CLI entrypoint (`main()`), never by app code. As noted
in §5's CDN purge caveat: a green CP2 run proves publish→observe latency
under today's cache-expiry semantics, not purge semantics — that distinction
still holds once the canary is continuously scheduled.

**System-owned rows must stay gate-clean:** `validateChangeset` (E5) runs
its publish-blocking gates against every effective category — the WCAG
contrast check applies regardless of `enabled` (the pack-size gates apply to
enabled categories only) — so the canary category (and any other
system-seeded row, e.g. §4's seed data) is not exempt: if one of them ever
fails a `block`-severity gate, it blocks every editor's publish, not just
the canary's own.

## 9. CP3 note (Google OAuth — Auth.js SSO armed)

Workstream E1 wires a real Auth.js v5 config (`apps/cms/src/server/auth.ts`):
a Google provider (SSO for real editors/publishers/admins) and, only outside
production, a "dev login" credentials provider the Playwright e2e harness and
local development use instead of a real Google account. CP3 is the
stakeholder checkpoint that arms Google for a deployed environment — nothing
here is run by any build task.

1. In the [Google Cloud Console](https://console.cloud.google.com/), create
   (or reuse) an OAuth 2.0 Client ID of type "Web application" under the
   project's **APIs & Services → Credentials**.
2. Add an **Authorized redirect URI** of
   `https://<staging-host>/api/auth/callback/google` (Auth.js's fixed
   callback path for the `google` provider — `<staging-host>` is the same
   Railway host from §2). Add the equivalent `http://localhost:3000/api/auth/callback/google`
   too if anyone will sign in against a non-e2e local dev server with real
   Google credentials.
3. Copy the generated **Client ID** and **Client secret** into Railway's env
   var UI (never into a committed file) as `AUTH_GOOGLE_ID` and
   `AUTH_GOOGLE_SECRET` respectively. `buildProviders` (`auth.ts`) only wires
   the Google provider once BOTH are present — see
   `apps/cms/test/auth-providers.test.ts`.
4. Set `ADMIN_EMAILS` (comma-separated, case-insensitive) to the email
   address(es) that should bootstrap as `admin` the first time they sign in,
   before any `profiles` row exists for them — see `src/server/roles.ts`'s
   `resolveRole`. Once a real `profiles` row exists for an email (set via the
   `/admin/profiles` screen), that row always wins over `ADMIN_EMAILS`, so
   this bootstrap value doesn't need to be kept in sync afterward.
5. Do **not** set `AUTH_DEV_LOGIN` on any deployed service. Confirm this
   directly rather than assuming it: hit
   `https://<staging-host>/api/auth/providers` (Auth.js's own provider-list
   endpoint) and confirm the JSON response has no `credentials` entry — only
   `google` (or `{}` before this step runs). This is the same check the E1
   task report's manual build verification used locally (`next build`/`next
   start` with `AUTH_DEV_LOGIN=1` deliberately set, confirming the provider
   list still excludes it because `NODE_ENV=production` always wins — see
   `auth.ts`'s `isDevLoginEnabled`).
6. Confirm `https://<staging-host>/login` renders a "Continue with Google"
   button and no dev-login email/role form.

## Rollback

If a bad publish reaches staging, use `rollbackTo` (same transactional path
as publish — see `apps/cms/src/server/publish.ts`) rather than editing the
`publishes` table by hand: it re-materializes a prior immutable version as a
new version, never rewinds the `contentVersion` pointer (§3.5). There is no
CMS UI yet (Workstream E), so until then a rollback is invoked the same way
§4 seeds a publish — a short local script calling `rollbackTo(db, session,
version, { purge })` against the staging `DATABASE_URL`.
