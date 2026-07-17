'use strict';

// ESLint config for tooling package.
// Only lints .js/.cjs/.mjs files (not .ts files, which are checked by tsc).
module.exports = [
  {
    files: ['**/*.{cjs,mjs,js}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
  },
];
