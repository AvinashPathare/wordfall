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
 * moduleNameMapper (H2 + H3a, reconciled at merge): originally written when
 * `@wordfall/game-hooks` resolved its OWN `react` from its own node_modules
 * (react@19.2.7, its devDependency at the time) while apps/mobile pinned
 * react@19.2.3 (Expo SDK 57's requirement) — two separate physical React
 * module instances. Jest resolves modules the plain Node.js way (walking up
 * `node_modules` from each importing file's physical location), so a real
 * `@wordfall/game-hooks` hook render dispatched against a different React
 * instance than the one that rendered the tree — `resolveDispatcher()` threw
 * "Invalid hook call" (reproduced RED in both H2 and H3a before this mapper;
 * see their reports).
 *
 * M3-8: `packages/game-hooks/package.json`'s own `react` devDependency is now
 * pinned to the exact same `19.2.3` apps/mobile uses (was `^19.2.7`) — the
 * two-physical-copies mismatch described above no longer exists at the
 * package.json level (verified: `packages/game-hooks/node_modules/react` and
 * `apps/mobile/node_modules/react` now resolve to the identical
 * `.pnpm/react@19.2.3/node_modules/react` directory). The mapper below STAYS
 * anyway, per the M3-8 brief's own "belt-and-braces" framing — it costs
 * nothing while versions agree, and keeps Jest correct the moment they next
 * drift apart (e.g. a future one-sided version bump on either package).
 *
 * VERIFIED (pre-M3-8, when the versions still actually differed): Metro's
 * bundler resolution does NOT have the same two-React problem — confirmed by
 * inspecting the actual production artifact, not by re-reading config.
 * `pnpm --filter @wordfall/mobile exec expo export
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
 * devDependency (react@19.2.7 at the time this was verified, physically at
 * packages/game-hooks/node_modules/react -> .pnpm/react@19.2.7 — see the
 * M3-8 note above for why that devDependency is 19.2.3 now, same as
 * apps/mobile). The likely mechanism: apps/mobile/metro.config.js pins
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
 *
 * `^react-native-worklets$` (H3b, added for react-native-reanimated 4 /
 * react-native-worklets 0.10 — the versions actually installed here, per
 * the H3b brief's "ground truth"): importing `react-native-reanimated` at
 * all (mocked via its own `react-native-reanimated/mock`, OR real/unmocked)
 * transitively does `import {...} from 'react-native-worklets'`
 * (`src/initializers.ts`). `react-native-worklets`' OWN `src/index.ts`
 * unconditionally calls `init()` at module-evaluation time, which under
 * Jest's default haste/module resolution (`.native.ts` preferred over
 * `.ts` for RN projects) resolves through to
 * `WorkletsModule/NativeWorklets.native.ts`'s `loadUnpackers()` — a real
 * native TurboModule call jest-expo's preset does not mock (only `expo-*`
 * native modules get its automatic mock treatment — see setup.js).
 * Reproduced empirically as `TypeError: Cannot read properties of
 * undefined (reading 'loadUnpackers')` the moment ANY file in this suite
 * imports `react-native-reanimated`, mocked or not (KeyCap, WordBoard,
 * LetterSlot and GallowsFigure all do from H3b onward, so this is
 * unavoidable, not opt-in).
 *
 * Two fixes were tried and rejected before this one: (1) pointing Jest's
 * top-level `resolver` option at `react-native-worklets/jest/resolver.js`
 * (the fix `react-native-worklets` ships and Reanimated's own docs point
 * to for exactly this native-module-under-Jest problem) fixes the
 * `loadUnpackers` crash, but Jest only supports ONE `resolver` per project
 * and this one silently replaces `@react-native/jest-preset`'s own
 * resolver (bundled transitively via jest-expo's preset) instead of
 * composing with it — reproduced empirically as a NEW, unrelated failure
 * across all four `expo-router/testing-library` suites (`splash`,
 * `settings`, `play-screen`, `composition-root`): `The method or property
 * expo-modules-core.requireNativeViewManager is not available on ios`
 * (expo-router's native-stack navigator transitively renders
 * `expo-glass-effect`'s `GlassView.ios.tsx`). (2) A hand-written resolver
 * that composes both (worklets' condition first, falling through to
 * `@react-native/jest-preset`'s resolver for everything else, replicating
 * the exact merge jest-expo's preset already does at the object level for
 * `moduleNameMapper`) was ALSO tried and STILL broke the same four suites
 * — confirmed empirically that Jest's zero-`resolver`-configured default
 * resolution path does something for native view managers that isn't
 * fully reachable through `options.defaultResolver` once ANY custom
 * `resolver` is installed, for reasons not further isolated here.
 *
 * The fix actually used avoids `resolver` entirely: `react-native-worklets`
 * ships its OWN ready-made Jest mock at `react-native-worklets/src/mock.ts`
 * (a plain, non-native JS implementation — no `init()`/TurboModule touch)
 * — `moduleNameMapper` (already proven, by the `react`/`jsx-runtime`
 * entries above, to merge safely with jest-expo's preset rather than
 * replacing it) redirects every `require('react-native-worklets')` to that
 * mock directly, by bare specifier, with no dependency on platform-
 * extension resolution order at all. Verified this fixes the
 * `loadUnpackers` crash AND keeps all four `expo-router/testing-library`
 * suites green AND lets REAL (unmocked) `react-native-reanimated` work
 * correctly for `GallowsFigure`'s `react-native-svg` `animatedProps` (the
 * `strokeDashoffset` initial value came through as the real registered
 * value, not lost — see `test/gallows.test.tsx`'s own file comment for why
 * `GallowsFigure`'s test needs real, not `/mock`'d, reanimated).
 *
 * Known fragility, accepted deliberately: `src/mock.ts` is an internal
 * (non-`package.json`-`exports`-documented) path, not a stable public entry
 * point like `react-native-reanimated`'s own `/mock` — a future
 * `react-native-worklets` release could relocate or rename it and silently
 * break this whole mapping. Mitigated by `apps/mobile/package.json` pinning
 * `react-native-worklets` to an EXACT version (`0.10.0`, no `^`/`~` range),
 * verified against — so this only ever breaks on a deliberate, reviewed
 * version bump, never a routine `pnpm install`.
 */
module.exports = {
  preset: 'jest-expo',
  moduleNameMapper: {
    '^react-native-worklets$': '<rootDir>/node_modules/react-native-worklets/src/mock.ts',
    '^react$': '<rootDir>/node_modules/react',
    '^react/jsx-runtime$': '<rootDir>/node_modules/react/jsx-runtime',
    '^react/jsx-dev-runtime$': '<rootDir>/node_modules/react/jsx-dev-runtime',
  },
};
