'use strict';

const { createConfig } = require('@wordfall/config/eslint.cjs');

// §2 boundary: game-core is pure domain logic — it must not import anything,
// workspace package or third-party.
module.exports = [
  {
    ignores: ['**/*.ts'],
  },
  ...createConfig({
    denyGroups: [
      {
        group: ['@wordfall/*', 'zod', 'react', 'react-*', 'react-native*'],
        message: '@wordfall/game-core must not import any package — it is pure, dependency-free TypeScript.',
      },
    ],
  }),
];
