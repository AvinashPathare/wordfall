/**
 * Generates the committed token outputs (`src/index.ts`, `dist/tokens.css`,
 * `dist/tokens.rn.json`) from `tokens.json`, the single source of truth.
 *
 * Hand-rolled rather than style-dictionary: the token set is small and fixed
 * for this milestone (6 colors, 2 font families, 6 motion values), so a short
 * script gives full control over the exact output shapes this task specifies
 * (`--wf-color-night` CSS naming, a plain RN JSON mirror) without fighting
 * style-dictionary's nested-token/platform-transform model or adding a
 * dependency — in keeping with ADR 0001's raw-TS, minimal-tooling posture.
 *
 * Run via `pnpm --filter @wordfall/design-tokens generate` (uses `tsx`, per
 * ADR 0001). `test/tokens.test.ts` parses the generated outputs and fails if
 * they drift from `tokens.json`, so this script must be re-run (and its
 * output re-committed) whenever `tokens.json` changes.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDir = path.dirname(fileURLToPath(import.meta.url));

interface Tokens {
  color: { night: string; panel: string; ink: string; gold: string; correct: string; wrong: string };
  font: {
    fredoka: { family: string; weights: number[] };
    inter: { family: string; weights: number[] };
  };
  motion: {
    reveal: number;
    keypress: number;
    keypressScale: number;
    stroke: number;
    overlayDelay: number;
    transitionMax: number;
  };
}

// Kebab-case fragment used in each motion key's `--wf-motion-<fragment>` CSS
// custom-property name (pinned explicitly, mirrored in test/tokens.test.ts).
const MOTION_CSS_NAME: Record<keyof Tokens['motion'], string> = {
  reveal: 'reveal',
  keypress: 'keypress',
  keypressScale: 'keypress-scale',
  stroke: 'stroke',
  overlayDelay: 'overlay-delay',
  transitionMax: 'transition-max',
};

function readTokens(): Tokens {
  return JSON.parse(readFileSync(path.join(packageDir, 'tokens.json'), 'utf8')) as Tokens;
}

function buildIndexTs(tokens: Tokens): string {
  return `// GENERATED FILE — do not hand-edit. Source: tokens.json. Regenerate with
// \`pnpm --filter @wordfall/design-tokens generate\` (build.ts).

export const tokens = ${JSON.stringify(tokens, null, 2)} as const;

export type Tokens = typeof tokens;

export { contrastRatio } from './contrast';
`;
}

function buildCss(tokens: Tokens): string {
  const lines: string[] = ['/* GENERATED FILE — do not hand-edit. Source: ../tokens.json. */', ':root {'];

  for (const [key, value] of Object.entries(tokens.color)) {
    lines.push(`  --wf-color-${key}: ${value};`);
  }
  for (const [family, def] of Object.entries(tokens.font)) {
    lines.push(`  --wf-font-${family}-family: ${def.family};`);
    lines.push(`  --wf-font-${family}-weights: ${def.weights.join(', ')};`);
  }
  for (const [key, cssName] of Object.entries(MOTION_CSS_NAME)) {
    const value = tokens.motion[key as keyof Tokens['motion']];
    const unit = key === 'keypressScale' ? '' : 'ms';
    lines.push(`  --wf-motion-${cssName}: ${value}${unit};`);
  }

  lines.push('}', '');
  return lines.join('\n');
}

function buildRnJson(tokens: Tokens): string {
  return `${JSON.stringify(tokens, null, 2)}\n`;
}

function main(): void {
  const tokens = readTokens();
  mkdirSync(path.join(packageDir, 'dist'), { recursive: true });
  writeFileSync(path.join(packageDir, 'src', 'index.ts'), buildIndexTs(tokens));
  writeFileSync(path.join(packageDir, 'dist', 'tokens.css'), buildCss(tokens));
  writeFileSync(path.join(packageDir, 'dist', 'tokens.rn.json'), buildRnJson(tokens));
}

main();
