'use strict';

const { createConfig } = require('@wordfall/config/eslint.cjs');

// §2 boundary: content-client may depend only on @wordfall/content-schema.
module.exports = createConfig({
  denyGroups: [
    {
      group: ['@wordfall/*', '!@wordfall/content-schema', 'react', 'react-*'],
      message: '@wordfall/content-client may only import @wordfall/content-schema.',
    },
  ],
});
