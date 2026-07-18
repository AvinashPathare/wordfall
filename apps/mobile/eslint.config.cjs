'use strict';

const { createAppConfig, createConfig } = require('@wordfall/config/eslint.cjs');

// §2 boundary: apps/mobile is the Expo/React Native client app (the mobile
// composition root) — mirrors apps/web/eslint.config.cjs's reasoning. It may
// import client view-models (@wordfall/game-hooks), @wordfall/content-client,
// @wordfall/game-core, @wordfall/design-tokens, @wordfall/analytics, and
// react/react-native — never @wordfall/content-schema directly (seed JSON is
// validated only via @wordfall/content-client's re-exported parseSnapshot,
// per the A3 boundary).
//
// Unlike apps/web (everything under src/), expo-router requires route files
// to live in a top-level app/ directory — the shared `createAppConfig`/
// `createConfig` factories only glob `src/**/*.{ts,tsx}` for the
// `no-content-literals` rule and the §2 `no-restricted-imports` deny-groups
// (every other consumer so far has been src/-only). Rather than editing the
// shared factory (which every other package also uses), broaden the two
// entries that carry those rules to also cover `app/**/*.{ts,tsx}` here.
function alsoCoverAppDir(entries) {
  return entries.map((entry) =>
    Array.isArray(entry.files) && entry.files.includes('src/**/*.{ts,tsx}')
      ? { ...entry, files: [...entry.files, 'app/**/*.{ts,tsx}'] }
      : entry
  );
}

module.exports = [
  ...alsoCoverAppDir(createAppConfig()),
  ...alsoCoverAppDir(
    createConfig({
      denyGroups: [
        {
          group: ['@wordfall/content-schema'],
          message:
            "apps/mobile may not import @wordfall/content-schema directly (use @wordfall/content-client's parseSnapshot).",
        },
      ],
    })
  ),
  {
    // Minimal RN-specific global: `__DEV__` is injected by the React Native/
    // Hermes runtime (and by jest-expo's test environment), not a standard
    // JS/DOM global — declared here (rather than pulling in the `globals`
    // npm package) since no rule in this config currently needs a broader
    // environment global set (see @wordfall/config/eslint.cjs — no
    // `eslint:recommended`/`no-undef` is wired in).
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      globals: {
        __DEV__: 'readonly',
      },
    },
  },
];
