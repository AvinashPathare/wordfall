'use strict';
const { createConfig } = require('@wordfall/config/eslint.cjs');
// No src/ dir here, so no boundary denyGroups — the factory still brings
// global ignores + the TypeScript parser so .ts tooling files are linted.
module.exports = createConfig();
