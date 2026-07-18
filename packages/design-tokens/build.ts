/**
 * Generates the committed token outputs (`src/index.ts`, `dist/tokens.css`,
 * `dist/tokens.rn.json`) from `tokens.json`, the single source of truth, and
 * (F2) the gallows stroke geometry (`dist/gallows.json`) from
 * `assets/gallows.svg`.
 *
 * Hand-rolled rather than style-dictionary: the token set is small and fixed
 * for this milestone (6 colors, 2 font families, 6 motion values), so a short
 * script gives full control over the exact output shapes this task specifies
 * (`--wf-color-night` CSS naming, a plain RN JSON mirror) without fighting
 * style-dictionary's nested-token/platform-transform model or adding a
 * dependency — in keeping with ADR 0001's raw-TS, minimal-tooling posture.
 * The gallows SVG is parsed the same way: a tiny regex-based reader rather
 * than a full SVG/XML parser dependency, since `assets/gallows.svg`'s shape
 * (flat `<path>` elements, no nesting/namespaces) is fixed and owned by this
 * package.
 *
 * Run via `pnpm --filter @wordfall/design-tokens generate` (uses `tsx`, per
 * ADR 0001). `test/tokens.test.ts` and `test/gallows.test.ts` parse the
 * generated outputs and fail if they drift from their sources, so this
 * script must be re-run (and its output re-committed) whenever
 * `tokens.json` or `assets/gallows.svg` changes.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { svgPathProperties } from 'svg-path-properties';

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

// -- F2: gallows asset pipeline -------------------------------------------

interface GallowsFrameSegment {
  d: string;
}

interface GallowsStroke {
  id: string;
  d: string;
  length: number;
}

interface GallowsData {
  viewBox: string;
  frame: GallowsFrameSegment[];
  strokes: GallowsStroke[];
}

// Fixed render order for the six body strokes (matches the brief's §4
// reveal sequence: head, torso, arm-l, arm-r, leg-l, then legs-face — the
// right leg + X eyes + frown that only appears on the final wrong guess).
// Pinned explicitly rather than derived from document order so a future
// reordering of paths in the SVG can't silently reorder the output.
const GALLOWS_STROKE_ORDER = ['head', 'torso', 'arm-l', 'arm-r', 'leg-l', 'legs-face'] as const;

// NOTE: `svg-path-properties` is pinned to exactly 1.3.0 (see package.json)
// because 2.x's arc-length quadrature returns NaN for `head`'s two-arc
// full-circle path — the `dx=0.01` epsilon that keeps the pair of
// semicircle `a` commands distinguishable (a standard technique for
// rendering a full circle as two arcs) pushes a `Math.acos` argument in
// 2.x's implementation microscopically outside [-1, 1] by floating-point
// rounding. 1.3.0's implementation doesn't hit that path and returns the
// correct 87.96 (== circumference of a radius-14 circle, 2 * PI * 14).

function readSvgAttr(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return match?.[1];
}

/**
 * Parses `assets/gallows.svg` into `dist/gallows.json`'s shape: the
 * `viewBox`, the `class="frame"` paths in document order, and the six `id`d
 * body-stroke paths in the fixed `GALLOWS_STROKE_ORDER`, each with its
 * measured total length (via `svg-path-properties`, which sums every
 * subpath of a multi-`M` `d` — needed for `legs-face`, which packs the
 * right leg, both X-eye strokes, and the frown into one multi-subpath
 * path). Exported (pure — no filesystem access) so `test/gallows.test.ts`
 * can re-run it over the committed source and assert the output is
 * byte-for-byte deterministic.
 */
export function buildGallows(svgSource: string): GallowsData {
  const viewBoxMatch = /\bviewBox="([^"]*)"/.exec(svgSource);
  if (!viewBoxMatch) {
    throw new Error('gallows.svg: missing viewBox attribute on <svg>');
  }
  const viewBox = viewBoxMatch[1] as string;

  const frame: GallowsFrameSegment[] = [];
  const strokesById = new Map<string, string>();

  for (const tagMatch of svgSource.matchAll(/<path\b[^>]*\/?>/g)) {
    const tag = tagMatch[0];
    const d = readSvgAttr(tag, 'd');
    if (!d) continue;

    const className = readSvgAttr(tag, 'class');
    const id = readSvgAttr(tag, 'id');
    if (className === 'frame') {
      frame.push({ d });
    } else if (id) {
      strokesById.set(id, d);
    }
  }

  const strokes: GallowsStroke[] = GALLOWS_STROKE_ORDER.map((id) => {
    const d = strokesById.get(id);
    if (!d) {
      throw new Error(`gallows.svg: missing expected stroke path id="${id}"`);
    }
    const rawLength = new svgPathProperties(d).getTotalLength();
    const length = Math.round(rawLength * 100) / 100;
    return { id, d, length };
  });

  return { viewBox, frame, strokes };
}

function buildGallowsJson(gallows: GallowsData): string {
  return `${JSON.stringify(gallows, null, 2)}\n`;
}

function main(): void {
  const tokens = readTokens();
  mkdirSync(path.join(packageDir, 'dist'), { recursive: true });
  writeFileSync(path.join(packageDir, 'src', 'index.ts'), buildIndexTs(tokens));
  writeFileSync(path.join(packageDir, 'dist', 'tokens.css'), buildCss(tokens));
  writeFileSync(path.join(packageDir, 'dist', 'tokens.rn.json'), buildRnJson(tokens));

  const gallowsSvg = readFileSync(path.join(packageDir, 'assets', 'gallows.svg'), 'utf8');
  const gallows = buildGallows(gallowsSvg);
  writeFileSync(path.join(packageDir, 'dist', 'gallows.json'), buildGallowsJson(gallows));
}

// Only run the generator when this file is executed directly (`tsx
// build.ts`, i.e. `pnpm generate`), not when it's imported as a module —
// `test/gallows.test.ts` imports `buildGallows` to re-run it in-process for
// the determinism assertion, and that import must not have the side effect
// of overwriting the committed `dist/` outputs.
const isMainModule = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) {
  main();
}
