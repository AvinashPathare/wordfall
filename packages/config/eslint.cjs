'use strict';

const tsParser = require('@typescript-eslint/parser');
const noContentLiterals = require('./rules/no-content-literals.cjs');

/**
 * Shared flat-config entry for globally ignoring generated output directories.
 * In ESLint 9+ flat config, an entry with ONLY an `ignores` key applies globally
 * to the entire config array, making it respect `.gitignore` semantics for
 * coverage/, dist/, and .turbo/ directories across all packages.
 *
 * @returns {unknown} an ESLint flat-config object
 */
function createGlobalIgnoresEntry() {
  return {
    ignores: [
      '**/coverage/**',
      '**/dist/**',
      '**/.turbo/**',
      // E5 hygiene item: generated Next.js/Playwright output, same recurring
      // "why is lint crawling generated output" friction the three entries
      // above already exist to close.
      '**/.next/**',
      '**/test-results/**',
      '**/playwright-report/**',
    ],
  };
}

/**
 * Shared flat-config entry that wires `@typescript-eslint/parser` onto
 * `**\/*.{ts,tsx}` files. ESLint's default parser (espree) cannot parse
 * TypeScript-only syntax (type annotations, etc.) — without this, ESLint
 * throws a parse error the moment real TypeScript syntax appears, which is
 * a real config gap, not something a package should work around by ignoring
 * its own `.ts` files (see commit 9568877 and its revert).
 *
 * Only the parser is wired here — not `@typescript-eslint`'s plugin or its
 * rules, which are out of scope for this fix.
 *
 * @param {{ jsx?: boolean }} [options] set `jsx: true` for packages whose
 *   TypeScript files use JSX (apps' `.tsx` sources), so `no-content-literals`'s
 *   `JSXText` visitor gets JSX-aware parsing.
 * @returns {unknown} an ESLint flat-config object
 */
function createTypeScriptParserEntry(options = {}) {
  const { jsx = false } = options;

  return {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsParser,
      ...(jsx ? { parserOptions: { ecmaFeatures: { jsx: true } } } : {}),
    },
  };
}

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
    createGlobalIgnoresEntry(),
    {
      files: ['**/*.{ts,cts,mts,js,cjs,mjs}'],
      languageOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    createTypeScriptParserEntry(),
    {
      // `.tsx` included alongside `.ts`: every package that has called
      // `createConfig` with `denyGroups` so far only had `.ts` sources under
      // `src/`, so `src/**/*.ts` alone was never actually a gap until
      // apps/web (the first consumer whose `src/` is `.tsx`-heavy) — a
      // `.ts`-only pattern would silently stop enforcing the §2 boundary
      // (e.g. "apps never import content-schema directly") on component
      // files.
      files: ['src/**/*.{ts,tsx}'],
      rules: {
        'no-restricted-imports': denyGroups.length > 0 ? ['error', { patterns: denyGroups }] : 'off',
      },
    },
  ];
}

// Seed category names and the fixed color palette below are the *enforcement*
// values for the "content is config, not code" invariant (PRD §content). They
// intentionally live here — the lint config, not app code — because a config
// file is allowed to know what content looks like; app source is not. A later
// design-tokens task may promote these to import from @wordfall/design-tokens
// / @wordfall/content-schema fixtures as the canonical source of truth instead
// of being duplicated here.
const SEED_CATEGORY_NAMES = ['Animals', 'Sports', 'Movies', 'Things', 'Food', 'Countries', 'Music', 'Science'];
const FIXED_COLOR_PALETTE = ['#20132B', '#2E1D3D', '#F4ECFF', '#FFB627', '#4ADE80', '#F0587B'];

/**
 * Flat-config array enforcing the "content is config, not code" invariant on
 * app source (`src/**\/*.{ts,tsx}`). Apps spread this into their local
 * `eslint.config.cjs` alongside `createConfig(...)`:
 *
 *   module.exports = [...createAppConfig(), ...createConfig({ denyGroups })];
 *
 * Mirrors `createConfig`'s shape: a broad matcher that sets `languageOptions`
 * (so the array is self-sufficient even when not combined with `createConfig`),
 * the shared TypeScript-parser entry, and a `src/**` -scoped matcher that
 * applies the `wordfall/no-content-literals` rule.
 *
 * @returns {unknown[]} an ESLint flat-config array
 */
function createAppConfig() {
  return [
    createGlobalIgnoresEntry(),
    {
      files: ['**/*.{ts,tsx,cts,mts,js,jsx,cjs,mjs}'],
      languageOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    createTypeScriptParserEntry({ jsx: true }),
    {
      files: ['src/**/*.{ts,tsx}'],
      plugins: {
        wordfall: {
          rules: {
            'no-content-literals': noContentLiterals,
          },
        },
      },
      rules: {
        'wordfall/no-content-literals': [
          'error',
          {
            forbiddenStrings: SEED_CATEGORY_NAMES,
            allowedHexColors: FIXED_COLOR_PALETTE,
          },
        ],
      },
    },
  ];
}

module.exports = { createConfig, createAppConfig };
