import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { buildGallows } from '../build';

const pkgDir = path.join(__dirname, '..');
const distPath = path.join(pkgDir, 'dist', 'gallows.json');
const svgPath = path.join(pkgDir, 'assets', 'gallows.svg');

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

function loadDistGallows(): GallowsData {
  return JSON.parse(readFileSync(distPath, 'utf8')) as GallowsData;
}

describe('gallows asset pipeline', () => {
  it('dist/gallows.json exists and parses', () => {
    expect(existsSync(distPath)).toBe(true);
    expect(() => loadDistGallows()).not.toThrow();
  });

  it('strokes are ordered exactly head, torso, arm-l, arm-r, leg-l, legs-face', () => {
    const gallows = loadDistGallows();
    expect(gallows.strokes.map((s) => s.id)).toEqual([
      'head',
      'torso',
      'arm-l',
      'arm-r',
      'leg-l',
      'legs-face',
    ]);
  });

  it('every stroke has a positive measured length and a non-empty path', () => {
    const gallows = loadDistGallows();
    for (const stroke of gallows.strokes) {
      expect(stroke.length).toBeGreaterThan(0);
      expect(stroke.d.length).toBeGreaterThan(0);
    }
  });

  it('legs-face (multi-subpath) length sums all subpaths, not just the first', () => {
    const gallows = loadDistGallows();
    const legsFace = gallows.strokes.find((s) => s.id === 'legs-face');
    const legL = gallows.strokes.find((s) => s.id === 'leg-l');
    expect(legsFace).toBeDefined();
    expect(legL).toBeDefined();

    // legs-face's own first subpath ("M 140 150 L 160 185", the right leg)
    // is a mirror of leg-l's single line and therefore the same length
    // (~40.31). If measurement only covered that first subpath instead of
    // summing across all six (right leg + 4 eye strokes + frown), the
    // measured length would equal leg-l's rather than exceed it by a wide
    // margin. Hand-computed total (line + 4 diagonal ticks + quadratic
    // frown, via exact/numeric integration) is ~86.45, so this asserts
    // comfortably below that while still requiring genuine multi-subpath
    // summation.
    expect(legsFace!.length).toBeGreaterThan(legL!.length + 20);
    expect(legsFace!.length).toBeGreaterThan(80);
  });

  it('re-running the generator over assets/gallows.svg is deterministic and matches the committed JSON', () => {
    const svgSource = readFileSync(svgPath, 'utf8');
    const regenerated = buildGallows(svgSource);
    const committed = loadDistGallows();
    expect(regenerated).toEqual(committed);
  });
});
