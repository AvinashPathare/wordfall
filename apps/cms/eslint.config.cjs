'use strict';

const { createConfig, createAppConfig } = require('@wordfall/config/eslint.cjs');

// §2 boundary: cms is a server app (Next.js App Router). It may not import
// client view-models (@wordfall/game-hooks) or React Native.
module.exports = [
  ...createAppConfig(),
  ...createConfig({
    denyGroups: [
      {
        group: ['@wordfall/game-hooks', 'react-native'],
        message: 'cms is a server app; it may not import client view-models or RN.',
      },
    ],
  }),
];
