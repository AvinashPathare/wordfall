'use strict';

const { createConfig } = require('@wordfall/config/eslint.cjs');

// §2 boundary: content-schema may depend only on zod.
module.exports = createConfig({
  denyGroups: [
    {
      group: ['@wordfall/*', 'react', 'react-*'],
      message: '@wordfall/content-schema may only import zod.',
    },
  ],
});
