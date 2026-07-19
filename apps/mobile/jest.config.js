/**
 * jest-expo's own preset (jest-expo/jest-preset.js) already ships a
 * pnpm-aware `transformIgnorePatterns`: its allow-list includes the literal
 * `.pnpm` path segment specifically so packages nested under pnpm's
 * `node_modules/.pnpm/<name>@<version>/node_modules/<name>` layout still get
 * Babel-transformed (the naive upstream React Native pattern, which only
 * checks the text immediately after a single `node_modules/`, would
 * otherwise treat `.pnpm` itself as an unrecognized "third-party" package
 * name and skip transforming everything beneath it). `react-native-*`
 * packages (`react-native-reanimated`, `-screens`, `-safe-area-context`,
 * `-gesture-handler`, `-worklets`) also fall inside that allow-list because
 * the pattern matches on a leading `react-native` substring. No override
 * needed here — see H1's report for the empirical spike this relied on.
 *
 * moduleNameMapper (H2 + H3a, reconciled at merge): `@wordfall/game-hooks`
 * resolves its OWN `react` from its own node_modules (react@19.2.7, its
 * devDependency) while apps/mobile pins react@19.2.3 (Expo SDK 57's
 * requirement) — two separate physical React module instances. Jest resolves
 * modules the plain Node.js way (walking up `node_modules` from each
 * importing file's physical location), so a real `@wordfall/game-hooks`
 * hook render dispatches against a different React instance than the one
 * that rendered the tree — `resolveDispatcher()` throws "Invalid hook call"
 * (reproduced RED in both H2 and H3a before this mapper; see their reports).
 *
 * VERIFIED: Metro's bundler resolution does NOT have the same two-React
 * problem — confirmed by inspecting the actual production artifact, not by
 * re-reading config. `pnpm --filter @wordfall/mobile exec expo export
 * --platform android --source-maps --output-dir dist-export` (reproduced
 * again with `--clear` to rule out a stale cache; both runs produced the
 * byte-identical bundle hash `entry-f0d5d36deb20ce119105658cae46bcd3.hbc`)
 * emits a source map whose `sources` array contains exactly ONE physical
 * `react` package copy across all 1797 modules:
 *   /node_modules/.pnpm/react@19.2.3/node_modules/react/index.js
 *   /node_modules/.pnpm/react@19.2.3/node_modules/react/jsx-runtime.js
 *   /node_modules/.pnpm/react@19.2.3/node_modules/react/cjs/react.production.js
 *   /node_modules/.pnpm/react@19.2.3/node_modules/react/cjs/react-jsx-runtime.production.js
 * There is no `react@19.2.7` module anywhere in the bundle. Crucially, the
 * bundle *does* include `@wordfall/game-hooks`'s own source
 * (/packages/game-hooks/src/{index,use-categories,use-content-sync,use-game-round}.ts)
 * — the exact file whose `import { useState, ... } from 'react'` was the
 * concern — and it resolves into that same single 19.2.3 copy, not its own
 * devDependency (react@19.2.7, physically at
 * packages/game-hooks/node_modules/react -> .pnpm/react@19.2.7). The likely
 * mechanism: apps/mobile/metro.config.js pins
 * `resolver.nodeModulesPaths = [apps/mobile/node_modules, <repo root>/node_modules]`
 * for this monorepo's `@wordfall/*` raw-TS-source packages, and in practice
 * (verified empirically here, since metro-resolver's hierarchical walk is
 * theoretically also active and its exact interaction with symlinked
 * workspace packages was not independently re-derived) every `react`
 * resolution in this build converges on apps/mobile's own copy. This mapper
 * still fixes Jest (which has no such Metro-specific resolution and needs
 * its own pin) and is kept as belt-and-braces protection against future
 * version drift between apps/mobile and packages/game-hooks.
 *
 * Fixed by pinning every module resolution of `react`/`react/jsx-runtime`/
 * `react/jsx-dev-runtime` (Babel's automatic JSX runtime uses the latter
 * two) to apps/mobile's OWN installed copy, regardless of which package's
 * source is doing the importing — `<rootDir>` is this package (apps/mobile),
 * and `node_modules/react` there is pnpm's own symlink to the exact react
 * version apps/mobile's package.json pins, so this stays correct across a
 * future react version bump without hand-editing a version number here.
 */
module.exports = {
  preset: 'jest-expo',
  moduleNameMapper: {
    '^react$': '<rootDir>/node_modules/react',
    '^react/jsx-runtime$': '<rootDir>/node_modules/react/jsx-runtime',
    '^react/jsx-dev-runtime$': '<rootDir>/node_modules/react/jsx-dev-runtime',
  },
};
