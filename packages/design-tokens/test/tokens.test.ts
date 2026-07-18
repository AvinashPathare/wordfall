import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { tokens, contrastRatio } from '../src/index';

const pkgDir = path.join(__dirname, '..');

function loadTokensJson(): {
  color: Record<string, string>;
  font: Record<string, { family: string; weights: number[] }>;
  motion: Record<string, number>;
} {
  return JSON.parse(readFileSync(path.join(pkgDir, 'tokens.json'), 'utf8'));
}

function loadDistCss(): string {
  return readFileSync(path.join(pkgDir, 'dist', 'tokens.css'), 'utf8');
}

function loadDistRn(): {
  color: Record<string, string>;
  font: Record<string, { family: string; weights: number[] }>;
  motion: Record<string, number>;
} {
  return JSON.parse(readFileSync(path.join(pkgDir, 'dist', 'tokens.rn.json'), 'utf8'));
}

// Parses `--custom-prop: value;` declarations out of the generated CSS file
// into a plain string-keyed map, so this test genuinely exercises the
// generated `dist/tokens.css` output rather than re-reading tokens.json.
function parseCssCustomProperties(css: string): Record<string, string> {
  const props: Record<string, string> = {};
  const re = /--([a-z0-9-]+):\s*([^;]+);/gi;
  for (const match of css.matchAll(re)) {
    const [, name, value] = match;
    props[name as string] = (value as string).trim();
  }
  return props;
}

// Maps each `tokens.motion` key to the kebab-case fragment used in its CSS
// custom-property name (`--wf-motion-<fragment>`), pinned explicitly rather
// than derived, so this test and the generator can't drift together.
const MOTION_CSS_NAME: Record<string, string> = {
  reveal: 'reveal',
  keypress: 'keypress',
  keypressScale: 'keypress-scale',
  stroke: 'stroke',
  overlayDelay: 'overlay-delay',
  transitionMax: 'transition-max',
};

describe('design tokens', () => {
  it('exposes the six fixed chrome colors with exact PRD values', () => {
    expect(tokens.color).toEqual({
      night: '#20132B',
      panel: '#2E1D3D',
      ink: '#F4ECFF',
      gold: '#FFB627',
      correct: '#4ADE80',
      wrong: '#F0587B',
    });
  });

  it('contrastRatio implements WCAG: #A78BFA vs night >= 4.5, #3B2B4E vs night < 4.5', () => {
    expect(contrastRatio('#A78BFA', tokens.color.night)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#3B2B4E', tokens.color.night)).toBeLessThan(4.5);
  });

  it('every fixed color used as text on Night passes 4.5:1 (ink, gold, correct, wrong)', () => {
    for (const hex of [tokens.color.ink, tokens.color.gold, tokens.color.correct, tokens.color.wrong]) {
      expect(contrastRatio(hex, tokens.color.night)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('motion tokens are reduced-motion-eligible data (numbers, ms), not CSS strings', () => {
    expect(tokens.motion).toEqual({
      reveal: 180,
      keypress: 90,
      keypressScale: 0.92,
      stroke: 500,
      overlayDelay: 550,
      transitionMax: 300,
    });
    for (const value of Object.values(tokens.motion)) {
      expect(typeof value).toBe('number');
    }
  });

  it('generated CSS custom properties and RN JSON agree with tokens.json', () => {
    const source = loadTokensJson();
    const css = parseCssCustomProperties(loadDistCss());
    const rn = loadDistRn();

    for (const [key, value] of Object.entries(source.color)) {
      expect(css[`wf-color-${key}`]).toBe(value);
      expect(rn.color[key]).toBe(value);
    }

    for (const [key, value] of Object.entries(source.font)) {
      expect(css[`wf-font-${key}-family`]).toBe(value.family);
      expect(css[`wf-font-${key}-weights`]).toBe(value.weights.join(', '));
      expect(rn.font[key]).toEqual(value);
    }

    for (const [key, value] of Object.entries(source.motion)) {
      const cssName = MOTION_CSS_NAME[key];
      const unit = key === 'keypressScale' ? '' : 'ms';
      expect(css[`wf-motion-${cssName}`]).toBe(`${value}${unit}`);
      expect(rn.motion[key]).toBe(value);
    }
  });
});
