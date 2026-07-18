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
 * NOTE: whether Metro's bundler resolution has the SAME two-React problem in
 * the real app is an OPEN QUESTION under verification (H3a's review showed
 * the earlier "Metro dedupes" claim was never proven and Metro's default
 * hierarchical lookup plausibly finds game-hooks' own copy too). This mapper
 * fixes Jest only; do not cite it as evidence the production bundle is safe.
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
