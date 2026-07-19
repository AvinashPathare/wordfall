'use strict';

const { createAppConfig, createConfig } = require('@wordfall/config/eslint.cjs');

// §2 boundary: apps/web is the browser client app (the composition root). It
// may import client view-models (@wordfall/game-hooks), @wordfall/content-client,
// @wordfall/game-core, @wordfall/design-tokens, @wordfall/analytics,
// @wordfall/word-board (M3-7a), and react/react-dom — never
// @wordfall/content-schema directly (seed JSON is validated only via
// @wordfall/content-client's re-exported parseSnapshot, per the A3 boundary)
// or react-native.
module.exports = [
  ...createAppConfig(),
  ...createConfig({
    denyGroups: [
      {
        group: ['@wordfall/content-schema', 'react-native'],
        message:
          "apps/web may not import @wordfall/content-schema directly (use @wordfall/content-client's parseSnapshot) or react-native.",
      },
    ],
  }),
];
