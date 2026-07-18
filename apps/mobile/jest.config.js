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
 * `moduleNameMapper` for `react`/`react/jsx-runtime`: `@wordfall/game-hooks`
 * declares its own `react` devDependency (`^19.2.7`, for its own vitest
 * suite) distinct from `apps/mobile`'s pinned `react@19.2.3` (Expo SDK 57's
 * requirement) — pnpm gives each package its own resolution, so under
 * Jest's Node-style `require` resolution (unlike Metro's bundler resolution
 * for the real app, which dedupes to one copy) rendering anything that calls
 * a real `@wordfall/game-hooks` hook (e.g. `useCategories` from
 * `app/categories.tsx`, H2) pulls in a second React instance and fails with
 * "Invalid hook call... more than one copy of React" — confirmed empirically
 * (test/categories.test.tsx's RED run, before this mapper was added).
 * Pinning both specifiers to apps/mobile's own installed copy forces every
 * `require('react')`/`require('react/jsx-runtime')` anywhere in the module
 * graph (including from inside `@wordfall/game-hooks`) through the same
 * instance. H1 hit the identical root cause for `useContentSync` and mocked
 * around it instead (see test/composition-root.test.ts) since fixing it was
 * out of that task's scope; this task's brief pre-authorizes this exact fix
 * (idempotent with any sibling task that also needs it).
 */
module.exports = {
  preset: 'jest-expo',
  moduleNameMapper: {
    '^react$': require.resolve('react'),
    '^react/jsx-runtime$': require.resolve('react/jsx-runtime'),
  },
};
