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
