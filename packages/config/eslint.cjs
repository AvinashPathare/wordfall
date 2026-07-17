'use strict';

/**
 * Shared ESLint 9+ flat-config factory for Wordfall workspace packages.
 *
 * Each package's `eslint.config.cjs` calls `createConfig({ denyGroups })` with the
 * §2 boundary rules for that package, encoded as `no-restricted-imports` `patterns`
 * groups. Only `src/**\/*.ts` source files are subject to the boundary rule — config
 * plumbing (this file, `vitest.config.ts`, `eslint.config.cjs`) is intentionally left
 * unlinted by it.
 *
 * @param {{ denyGroups?: Array<{ group: string[]; message: string }> }} [options]
 * @returns {unknown[]} an ESLint flat-config array
 */
function createConfig(options = {}) {
  const { denyGroups = [] } = options;

  return [
    {
      files: ['**/*.{ts,cts,mts,js,cjs,mjs}'],
      languageOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    {
      files: ['src/**/*.ts'],
      rules: {
        'no-restricted-imports': denyGroups.length > 0 ? ['error', { patterns: denyGroups }] : 'off',
      },
    },
  ];
}

module.exports = { createConfig };
