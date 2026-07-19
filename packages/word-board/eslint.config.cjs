'use strict';

const { createConfig } = require('@wordfall/config/eslint.cjs');

// §2 boundary: word-board is a pure presentational UI package (extracted
// from apps/web, M3-7a) — it may import @wordfall/game-core (for the `Cell`
// type the board renders) and react; never any other @wordfall/* package
// (never analytics/services/content-client — those are web-app concerns,
// not board concerns), and never react-dom/react-native directly from its
// own src (react-dom is only ever a devDependency, pulled in transitively by
// @testing-library/react for this package's own tests).
module.exports = createConfig({
  denyGroups: [
    {
      group: ['@wordfall/*', '!@wordfall/game-core', 'react-dom', 'react-native*'],
      message: '@wordfall/word-board may only import @wordfall/game-core and react.',
    },
  ],
});
