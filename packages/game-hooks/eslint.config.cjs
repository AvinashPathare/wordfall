'use strict';

const { createConfig } = require('@wordfall/config/eslint.cjs');

// §2 boundary: game-hooks may import @wordfall/game-core, @wordfall/content-client,
// @wordfall/analytics and react — never content-schema, design-tokens, or a
// platform-specific react renderer.
module.exports = createConfig({
  denyGroups: [
    {
      group: ['@wordfall/content-schema', '@wordfall/design-tokens', 'react-dom', 'react-native'],
      message:
        '@wordfall/game-hooks may only import @wordfall/game-core, @wordfall/content-client, @wordfall/analytics, and react.',
    },
  ],
});
