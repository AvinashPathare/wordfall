'use strict';

// NOTE: `describe`/`it`/`expect` are Vitest globals (enabled via `globals: true`
// in this package's vitest.config.ts), not imported. Vitest's package is
// ESM-only and throws if `require('vitest')` is called from a CommonJS module
// like this one, so this test file relies on the injected globals instead.
/* global describe, it, expect */

const { RuleTester, Linter } = require('eslint');

const rule = require('./no-content-literals.cjs');
const { createAppConfig } = require('../eslint.cjs');

// ESLint's RuleTester expects a Mocha-shaped test framework by default. Wire it
// to vitest's describe/it so `pnpm test` (vitest) drives the rule tests.
RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const forbiddenStrings = ['Animals', 'Sports', 'Movies', 'Things', 'Food', 'Countries', 'Music', 'Science'];
const allowedHexColors = ['#20132B', '#2E1D3D', '#F4ECFF', '#FFB627', '#4ADE80', '#F0587B'];

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
  },
});

ruleTester.run('no-content-literals', rule, {
  valid: [
    // Non-content strings are unaffected.
    { code: 'const label = "Retry";', options: [{ forbiddenStrings, allowedHexColors }] },
    // Colors in the fixed palette are allowed.
    { code: 'const bg = "#20132B";', options: [{ forbiddenStrings, allowedHexColors }] },
    { code: 'const bg = "#20132b";', options: [{ forbiddenStrings, allowedHexColors }] },
    // Template literals WITH expressions are not statically checkable — never flagged.
    { code: 'const category = `${name}`;', options: [{ forbiddenStrings, allowedHexColors }] },
    { code: 'const label = `Animals ${name}`;', options: [{ forbiddenStrings, allowedHexColors }] },
    // Options omitted entirely -> no forbidden strings, but hex literals still
    // flagged (see invalid case below covering the empty-allowlist behavior).
    { code: 'const label = "Retry";', options: [] },
    // A hex-like fragment inside a larger sentence is not an exact hex literal
    // and must not be flagged (exact-match semantics only).
    {
      code: 'const help = "Pick a color like #FFB627 for accents.";',
      options: [{ forbiddenStrings, allowedHexColors }],
    },
    // Trailing/leading whitespace breaks the exact hex match.
    { code: 'const bg = "#20132B ";', options: [{ forbiddenStrings, allowedHexColors }] },
    // 5-digit hex strings should NOT match and should be valid.
    { code: 'const tag = "#abcde";', options: [{ forbiddenStrings, allowedHexColors }] },
    // JSX text with non-forbidden content is valid.
    {
      code: '<h2>Retry</h2>',
      options: [{ forbiddenStrings, allowedHexColors }],
      languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    },
    // Whitespace-only JSX text is valid (ignored).
    {
      code: '<h2>  </h2>',
      options: [{ forbiddenStrings, allowedHexColors }],
      languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    },
  ],
  invalid: [
    {
      code: 'const category = "Animals";',
      options: [{ forbiddenStrings, allowedHexColors }],
      errors: [{ messageId: 'contentLiteral' }],
    },
    {
      code: "const category = 'animals';",
      options: [{ forbiddenStrings, allowedHexColors }],
      errors: [{ messageId: 'contentLiteral' }],
    },
    {
      code: 'const color = "#A78BFA";',
      options: [{ forbiddenStrings, allowedHexColors }],
      errors: [{ messageId: 'rawHexColor' }],
    },
    {
      code: 'const color = "#a78bfa";',
      options: [{ forbiddenStrings, allowedHexColors }],
      errors: [{ messageId: 'rawHexColor' }],
    },
    {
      code: 'const category = `Animals`;',
      options: [{ forbiddenStrings, allowedHexColors }],
      errors: [{ messageId: 'contentLiteral' }],
    },
    // Empty/omitted allowedHexColors: every hex literal is forbidden (allowlist
    // defaults to empty, i.e. "nothing is pre-approved").
    {
      code: 'const bg = "#20132B";',
      options: [{ forbiddenStrings: [] }],
      errors: [{ messageId: 'rawHexColor' }],
    },
    // Options object entirely omitted behaves the same as all-empty arrays.
    {
      code: 'const bg = "#20132B";',
      errors: [{ messageId: 'rawHexColor' }],
    },
    // JSX text with forbidden content errors.
    {
      code: '<h2>Animals</h2>',
      options: [{ forbiddenStrings, allowedHexColors }],
      errors: [{ messageId: 'contentLiteral' }],
      languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    },
  ],
});

describe('createAppConfig scoping (integration)', () => {
  const linter = new Linter();
  const config = createAppConfig();

  it('flags a hardcoded category name in an app src file', () => {
    const messages = linter.verify('const category = "Animals";', config, 'src/Foo.tsx');
    expect(messages).toHaveLength(1);
    expect(messages[0].messageId).toBe('contentLiteral');
  });

  it('does not flag the same literal outside src/**', () => {
    const messages = linter.verify('const category = "Animals";', config, 'test/x.ts');
    expect(messages).toHaveLength(0);
  });

  it('does not flag the same literal in a fixtures-style path outside src/**', () => {
    const messages = linter.verify('const category = "Animals";', config, 'fixtures/valid.json.ts');
    expect(messages).toHaveLength(0);
  });

  it('flags a non-palette hex color from factory config in src/**/*.tsx', () => {
    const messages = linter.verify('const color = "#A78BFA";', config, 'src/Colors.tsx');
    expect(messages).toHaveLength(1);
    expect(messages[0].messageId).toBe('rawHexColor');
  });

  it('does not flag a palette hex color from factory config in src/**/*.tsx', () => {
    const messages = linter.verify('const color = "#20132B";', config, 'src/Colors.tsx');
    expect(messages).toHaveLength(0);
  });
});
