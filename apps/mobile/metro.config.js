const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// pnpm monorepo (H1 Metro/pnpm spike): every `@wordfall/*` workspace package
// is consumed as raw TypeScript source via its own package.json `exports`
// field (e.g. `"@wordfall/content-client": "./src/index.ts"` — see
// packages/*/package.json), not a pre-built `dist/`. Metro's default config
// only watches/resolves files under its own project root
// (`apps/mobile`), so a sibling package living at `../../packages/*` is
// invisible to it without both of the following:
//
// 1. `watchFolders` — Metro's file watcher (and therefore its module graph)
//    only sees changes under these roots. pnpm symlinks each workspace
//    package into `apps/mobile/node_modules/@wordfall/*`, but the *real*
//    files those symlinks point at live under the repo root, so the repo
//    root has to be a watch folder for Metro to see them at all.
// 2. `resolver.nodeModulesPaths` — pnpm's non-hoisted, content-addressable
//    store (`<root>/node_modules/.pnpm/...`) means a workspace package's own
//    dependencies (e.g. `@wordfall/content-client`'s `zod`/`idb-keyval`,
//    transitively via `@wordfall/content-schema`) are NOT necessarily
//    reachable via plain upward directory-walk `node_modules` resolution
//    from `apps/mobile`. Adding the repo root's `node_modules` as a second
//    lookup path lets Metro's resolver fall back to it.
//
// Metro resolves through symlinks automatically (no extra flag needed in
// this Metro version) and has `resolver.unstable_enablePackageExports: true`
// on by default (see `metro-config`'s `defaults/index.js`), which is what
// lets it honor those raw-`.ts` `exports` entries in the first place.
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules'), path.resolve(workspaceRoot, 'node_modules')];

module.exports = config;
