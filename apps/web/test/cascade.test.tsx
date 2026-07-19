import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Cell } from '@wordfall/game-core';
import { WordBoard } from '@wordfall/word-board';
import boardStyles from '@wordfall/word-board/WordBoard.module.css';
import keyCapStyles from '../src/components/KeyCap.module.css';
import { ServicesProvider } from '../src/app/services';
import { Play } from '../src/screens/Play';
import { buildStubServices } from './fixtures';

// Only the new "Play wires pulseEnabled..." describe block below actually
// drives a round to completion (§ G4 review Fix 1b) — mocked the same way
// play-screen.test.tsx / overlay.test.tsx / splash.test.tsx do, since
// jsdom has no indexedDB for the real implementation to write to.
vi.mock('../src/lib/returning', () => ({ markRoundCompleted: vi.fn() }));

// G8: `Play` now fires `soundManager.play(...)` on every guess/round-end.
// `SoundManager` itself already swallows every error (a failed sound must
// never affect gameplay — see `src/lib/sound.ts`'s own doc comment), so this
// suite's assertions are unaffected either way; mocked purely to keep this
// file's output free of jsdom's "HTMLMediaElement not implemented" console
// noise, the same rationale overlay.test.tsx applies to `canvas-confetti`.
vi.mock('howler', () => ({ Howl: vi.fn(() => ({ play: vi.fn() })) }));

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function letterCell(char: string, revealed: boolean): Cell {
  return { char, kind: 'letter', revealed };
}

describe('WordBoard reveal cascade', () => {
  it('a multi-position reveal staggers each newly revealed slot animation-delay by index * 40ms, in board order', () => {
    // Word "CAT DOG" as two groups; guessing 'A' would only reveal one
    // position — use two 'D's across groups instead, so a single guess
    // reveals two slots to exercise ordering across group boundaries.
    const before: Cell[][] = [
      [letterCell('D', false), letterCell('A', false)],
      [letterCell('D', false), letterCell('O', false)],
    ];
    const after: Cell[][] = [
      [letterCell('D', true), letterCell('A', false)],
      [letterCell('D', true), letterCell('O', false)],
    ];

    const { rerender } = render(<WordBoard words={before} />);
    rerender(<WordBoard words={after} />);

    const revealedSpans = screen.getAllByText('D');
    expect(revealedSpans).toHaveLength(2);
    expect(revealedSpans[0]!.style.animationDelay).toBe('0ms');
    expect(revealedSpans[1]!.style.animationDelay).toBe('40ms');
  });

  it('a three-position reveal in one group staggers 0ms/40ms/80ms in reading order', () => {
    const before: Cell[][] = [[letterCell('A', false), letterCell('A', false), letterCell('B', false), letterCell('A', false)]];
    const after: Cell[][] = [[letterCell('A', true), letterCell('A', true), letterCell('B', false), letterCell('A', true)]];

    const { rerender } = render(<WordBoard words={before} />);
    rerender(<WordBoard words={after} />);

    const revealedSpans = screen.getAllByText('A');
    expect(revealedSpans).toHaveLength(3);
    expect(revealedSpans.map((span) => span.style.animationDelay)).toEqual(['0ms', '40ms', '80ms']);
  });

  it('a cell already revealed in a prior render is not re-staggered (and does not shift a later reveal\'s index) on a later, unrelated reveal', () => {
    const first: Cell[][] = [[letterCell('A', false), letterCell('B', false)]];
    const second: Cell[][] = [[letterCell('A', true), letterCell('B', false)]];
    const third: Cell[][] = [[letterCell('A', true), letterCell('B', true)]];

    const { rerender } = render(<WordBoard words={first} />);
    rerender(<WordBoard words={second} />);

    expect(screen.getByText('A').style.animationDelay).toBe('0ms');

    rerender(<WordBoard words={third} />);

    // B is the only *newly* revealed cell on this render, so it gets index 0
    // — not index 1, which is what A being (wrongly) recounted would produce.
    // A's own animation already fired on the previous render (the CSS class
    // that triggers it doesn't change again), so its inline delay for *this*
    // render is no longer meaningful and is correctly omitted (not carried
    // forward — React re-derives `style` fresh every render).
    expect(screen.getByText('B').style.animationDelay).toBe('0ms');
  });

  it('the reveal pop animation itself is still the reveal token (180ms) per LetterSlot.module.css', () => {
    // M3-7a: LetterSlot.module.css moved to packages/word-board/src (crosses
    // the package boundary from this file's own apps/web/test/ location, same
    // relative-fs-read technique this test already used pre-extraction).
    const cssPath = path.join(__dirname, '../../../packages/word-board/src/LetterSlot.module.css');
    const css = readFileSync(cssPath, 'utf-8');
    expect(css).toContain('var(--wf-motion-reveal)');
  });
});

describe('WordBoard "one letter left" pulse', () => {
  it('gains the pulse class when exactly one distinct unrevealed letter remains', () => {
    // "CAT" with C, T revealed — only 'A' remains unrevealed, and only once.
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false), letterCell('T', true)]];

    render(<WordBoard words={words} />);

    expect(screen.getByRole('group').className.split(' ')).toContain(boardStyles.pulse);
  });

  it('does not gain the pulse class when two or more distinct letters remain unrevealed', () => {
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false), letterCell('T', false)]];

    render(<WordBoard words={words} />);

    expect(screen.getByRole('group').className.split(' ')).not.toContain(boardStyles.pulse);
  });

  it('does not gain the pulse class once nothing remains unrevealed (fully solved)', () => {
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', true), letterCell('T', true)]];

    render(<WordBoard words={words} />);

    expect(screen.getByRole('group').className.split(' ')).not.toContain(boardStyles.pulse);
  });

  it('the pulse animation is transform-only (WordBoard.module.css)', () => {
    // M3-7a: WordBoard.module.css moved to packages/word-board/src.
    const cssPath = path.join(__dirname, '../../../packages/word-board/src/WordBoard.module.css');
    const css = readFileSync(cssPath, 'utf-8');
    const pulseKeyframes = css.slice(css.indexOf('@keyframes'));
    expect(pulseKeyframes).toContain('transform');
    expect(pulseKeyframes).not.toMatch(/\bopacity\s*:/);
    expect(pulseKeyframes).not.toMatch(/\bcolor\s*:/);
  });
});

describe('WordBoard pulseEnabled prop (§ G4 review Fix 1b)', () => {
  // Defense in depth alongside the animations.ts settle-gate fix (Fix 1a):
  // a dead round (lost/won) has no business pulsing at all, regardless of
  // how many distinct letters are unrevealed — the pulse is a "still
  // playing, almost there" affordance.
  it('pulseEnabled={false} suppresses the pulse class even with exactly one distinct unrevealed letter', () => {
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false), letterCell('T', true)]];

    render(<WordBoard words={words} pulseEnabled={false} />);

    expect(screen.getByRole('group').className.split(' ')).not.toContain(boardStyles.pulse);
  });

  it('pulseEnabled defaults to true when the prop is omitted (regression: existing callers keep pulsing)', () => {
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false), letterCell('T', true)]];

    render(<WordBoard words={words} />);

    expect(screen.getByRole('group').className.split(' ')).toContain(boardStyles.pulse);
  });

  it('pulseEnabled={true} still pulses with exactly one distinct unrevealed letter (explicit true, same as default)', () => {
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false), letterCell('T', true)]];

    render(<WordBoard words={words} pulseEnabled={true} />);

    expect(screen.getByRole('group').className.split(' ')).toContain(boardStyles.pulse);
  });
});

describe('reduced motion (cascade + pulse)', () => {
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

  it('does not branch on matchMedia — WordBoard rendering (cascade delays + pulse) is identical regardless of prefers-reduced-motion (killed purely by global CSS, no extra JS)', () => {
    const words: Cell[][] = [[letterCell('C', true), letterCell('A', false), letterCell('T', true)]];

    mockMatchMedia(true);
    const { container: reduced } = render(<WordBoard words={words} />);
    const reducedHTML = reduced.innerHTML;
    cleanup();

    mockMatchMedia(false);
    const { container: full } = render(<WordBoard words={words} />);

    expect(full.innerHTML).toBe(reducedHTML);
  });
});

// --- Folded G3a-review item -------------------------------------------------
// Physical-keyboard guesses previously produced no keypress animation on the
// matching on-screen KeyCap (the old animation was `:active`-only, and
// keydown never touched the button). Play now tracks a transient
// `pressedLetter` and forwards it through Keyboard -> KeyCap as a `pressed`
// prop applied for BOTH input paths, cleared on `animationend`.
const VALID_CATEGORY_ID = 'cat-alpha';
const ANSWER = 'ALPHA';

function renderPlay() {
  const router = createMemoryRouter(
    [
      { path: '/play/:categoryId', element: <Play /> },
      { path: '/categories', element: <div data-testid="categories-screen">Categories</div> },
    ],
    { initialEntries: [`/play/${VALID_CATEGORY_ID}`] }
  );

  return render(
    <ServicesProvider services={buildStubServices()}>
      <RouterProvider router={router} />
    </ServicesProvider>
  );
}

describe('Play wires pulseEnabled to round.status (§ G4 review Fix 1b)', () => {
  // ALPHA's letters are A, L, P, H — none of the below appear in it, so
  // guessing all six always loses without ever touching a correct letter
  // (mirrors overlay.test.tsx's WRONG_LETTERS).
  const WRONG_LETTERS = ['Z', 'X', 'Q', 'J', 'V', 'W'];

  it('a still-playing round down to one distinct unrevealed letter pulses; the same round after losing its last life does not (the G4 review deadlock scenario)', async () => {
    renderPlay();
    await screen.findAllByTestId('word-group');

    const user = userEvent.setup();
    const boardGroup = () => within(screen.getByTestId('board-area')).getByRole('group');

    // Guess every ALPHA letter except 'A' — leaves exactly one distinct
    // unrevealed letter ('A', at two positions) while still playing.
    for (const letter of ['L', 'P', 'H']) {
      await user.click(screen.getByRole('button', { name: new RegExp(`^Letter ${letter} —`) }));
    }
    expect(boardGroup().className.split(' ')).toContain(boardStyles.pulse);

    // Exhaust all 6 lives on letters that never appear in ALPHA -> lost,
    // with the same single distinct unrevealed letter ('A') still standing.
    for (const letter of WRONG_LETTERS) {
      await user.click(screen.getByRole('button', { name: new RegExp(`^Letter ${letter} —`) }));
    }

    await screen.findByRole('dialog'); // round has ended and settled
    expect(boardGroup().className.split(' ')).not.toContain(boardStyles.pulse);
  });
});

describe('KeyCap keypress animation on both input paths (folded item)', () => {
  it('keydown \'A\' -> the A KeyCap gains the pressed class, then loses it on animationend', async () => {
    renderPlay();
    await screen.findAllByTestId('word-group');

    fireEvent.keyDown(window, { key: 'a' });

    const button = await screen.findByRole('button', { name: 'Letter A — correct' });
    expect(button.className.split(' ')).toContain(keyCapStyles.pressed);

    // jsdom has no `window.AnimationEvent`, but its CSSStyleDeclaration does
    // expose `WebkitAnimation` — so React's feature detection (real browsers
    // never hit this branch) resolves `onAnimationEnd` to the vendor-prefixed
    // native event `webkitAnimationEnd` rather than plain `animationend` in
    // this environment. `fireEvent.animationEnd` (plain `animationend`) is a
    // no-op here; dispatching the resolved event name directly is the
    // reliable way to simulate "the animation just finished" under jsdom.
    fireEvent(button, new Event('webkitAnimationEnd', { bubbles: true, cancelable: true }));

    expect(button.className.split(' ')).not.toContain(keyCapStyles.pressed);
  });

  it('a click guess also applies the pressed class (both input paths get the animation)', async () => {
    const user = userEvent.setup();
    renderPlay();
    await screen.findAllByTestId('word-group');

    const before = screen.getByRole('button', { name: 'Letter L — not yet guessed' });
    await user.click(before);

    const after = await screen.findByRole('button', { name: `Letter L — ${ANSWER.includes('L') ? 'correct' : 'wrong'}` });
    expect(after.className.split(' ')).toContain(keyCapStyles.pressed);
  });
});
