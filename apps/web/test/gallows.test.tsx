import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import gallows from '@wordfall/design-tokens/gallows.json';
import { GallowsFigure } from '../src/components/GallowsFigure';
import styles from '../src/components/GallowsFigure.module.css';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cssPath = path.join(__dirname, '../src/components/GallowsFigure.module.css');

const TOTAL = gallows.strokes.length; // 6, per G0's dist/gallows.json: head, torso, arm-l, arm-r, leg-l, legs-face

// SVG elements' `.className` is an `SVGAnimatedString`, not a plain string
// (unlike HTML elements) — read the raw `class` attribute instead.
function classesOf(element: Element): string[] {
  return (element.getAttribute('class') ?? '').split(' ').filter(Boolean);
}

describe('GallowsFigure', () => {
  it('always renders every frame path regardless of wrongCount (the gallows post/beam never depends on wrong guesses)', () => {
    const { container: zero } = render(<GallowsFigure wrongCount={0} />);
    expect(zero.querySelectorAll(`.${styles.frame}`)).toHaveLength(gallows.frame.length);
    cleanup();

    const { container: full } = render(<GallowsFigure wrongCount={6} />);
    expect(full.querySelectorAll(`.${styles.frame}`)).toHaveLength(gallows.frame.length);
  });

  it('renders zero strokes at wrongCount 0', () => {
    render(<GallowsFigure wrongCount={0} />);

    for (const stroke of gallows.strokes) {
      expect(screen.queryByTestId(`gallows-stroke-${stroke.id}`)).not.toBeInTheDocument();
    }
  });

  it('renders exactly head, torso, arm-l at wrongCount 3', () => {
    render(<GallowsFigure wrongCount={3} />);

    expect(screen.getByTestId('gallows-stroke-head')).toBeInTheDocument();
    expect(screen.getByTestId('gallows-stroke-torso')).toBeInTheDocument();
    expect(screen.getByTestId('gallows-stroke-arm-l')).toBeInTheDocument();
    expect(screen.queryByTestId('gallows-stroke-arm-r')).not.toBeInTheDocument();
    expect(screen.queryByTestId('gallows-stroke-leg-l')).not.toBeInTheDocument();
    expect(screen.queryByTestId('gallows-stroke-legs-face')).not.toBeInTheDocument();
  });

  it('renders all six strokes at wrongCount 6, including legs-face (the face is bundled onto the final stroke)', () => {
    render(<GallowsFigure wrongCount={6} />);

    for (const stroke of gallows.strokes) {
      expect(screen.getByTestId(`gallows-stroke-${stroke.id}`)).toBeInTheDocument();
    }
  });

  it('the face (part of legs-face) is absent before the final, 6th wrong guess', () => {
    render(<GallowsFigure wrongCount={5} />);

    expect(screen.queryByTestId('gallows-stroke-legs-face')).not.toBeInTheDocument();
  });

  it('only the newest stroke gets the draw-on class; earlier strokes are static and fully drawn (dashoffset 0)', () => {
    render(<GallowsFigure wrongCount={3} />);

    const head = screen.getByTestId('gallows-stroke-head');
    const torso = screen.getByTestId('gallows-stroke-torso');
    const armL = screen.getByTestId('gallows-stroke-arm-l');

    expect(classesOf(head)).not.toContain(styles.drawOn);
    expect(classesOf(torso)).not.toContain(styles.drawOn);
    expect(classesOf(armL)).toContain(styles.drawOn);

    expect(head.style.strokeDashoffset).toBe('0');
    expect(torso.style.strokeDashoffset).toBe('0');
  });

  it("the newest stroke's stroke-dasharray/stroke-dashoffset are seeded from the JSON's measured length", () => {
    render(<GallowsFigure wrongCount={3} />);

    const armL = screen.getByTestId('gallows-stroke-arm-l');
    const length = gallows.strokes.find((s) => s.id === 'arm-l')!.length;

    expect(armL.style.strokeDasharray).toBe(String(length));
    expect(armL.style.strokeDashoffset).toBe(String(length));
  });

  it('draw-on animation duration is the stroke token (500ms, var(--wf-motion-stroke))', () => {
    const css = readFileSync(cssPath, 'utf-8');
    const drawOnRule = css.slice(css.indexOf('.drawOn'));
    expect(drawOnRule).toContain('var(--wf-motion-stroke)');
  });

  it('stroke color is var(--category)', () => {
    const css = readFileSync(cssPath, 'utf-8');
    expect(css).toContain('var(--category');
  });

  it('svg has role="img" with a stage label, e.g. "3 of 6 wrong guesses"', () => {
    render(<GallowsFigure wrongCount={3} />);

    expect(screen.getByRole('img', { name: `3 of ${TOTAL} wrong guesses` })).toBeInTheDocument();
  });

  it('is axe-clean', async () => {
    const { container } = render(<GallowsFigure wrongCount={4} />);

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});

describe('GallowsFigure reduced motion', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockMatchMedia(matches: boolean): void {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
  }

  it('global.css kills every animation/transition duration under prefers-reduced-motion: reduce, via a universal selector that covers the gallows strokes too', () => {
    const globalCssPath = path.join(__dirname, '../src/styles/global.css');
    const css = readFileSync(globalCssPath, 'utf-8');
    const reduceBlock = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));

    expect(reduceBlock).toContain('*::before');
    expect(reduceBlock).toContain('*::after');
    expect(reduceBlock).toContain('animation-duration: 0.01ms !important');
    expect(reduceBlock).toContain('transition-duration: 0.01ms !important');
  });

  it('does not branch on matchMedia — rendering is identical whether prefers-reduced-motion reports reduce or not (motion is killed purely by global CSS, no extra JS)', () => {
    mockMatchMedia(true);
    const { container: reduced } = render(<GallowsFigure wrongCount={3} />);
    const reducedHTML = reduced.innerHTML;
    cleanup();

    mockMatchMedia(false);
    const { container: full } = render(<GallowsFigure wrongCount={3} />);

    expect(full.innerHTML).toBe(reducedHTML);
  });
});
