'use strict';

const { createConfig } = require('@wordfall/config/eslint.cjs');

// §2 boundary: design-tokens must not depend on other workspace packages or react.
module.exports = createConfig({
  denyGroups: [
    {
      group: ['@wordfall/*', 'react', 'react-*'],
      message: '@wordfall/design-tokens must not import other workspace packages or react.',
    },
  ],
});
