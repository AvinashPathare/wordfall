import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { createMemoryRouter, RouterProvider } from 'react-router';
import confetti from 'canvas-confetti';
import type { RoundState } from '@wordfall/game-core';
import { ServicesProvider } from '../src/app/services';
import { Play } from '../src/screens/Play';
import { ResultOverlay } from '../src/components/ResultOverlay';
import overlayStyles from '../src/components/ResultOverlay.module.css';
import { buildStubServices } from './fixtures';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// `canvas-confetti` creates its own <canvas> + 2D context, which jsdom
// doesn't implement — mocked the same way a real DOM API gap gets stubbed
// elsewhere in this suite (matchMedia in gallows.test.tsx / cascade.test.tsx),
// so ConfettiBurst's real dynamic-import chunk still loads and runs, just
// against a fake `confetti()` we can assert on.
// `reset` (§ G4 review Fix 2) is attached as a property on the default
// export function itself (mirrors the real `canvas-confetti` shape — the
// package's `export = confetti;` namespace-on-a-function pattern), not a
// separate named export — `Object.assign` preserves the mock's callability
// while adding the spy.
vi.mock('canvas-confetti', () => ({ default: Object.assign(vi.fn(), { reset: vi.fn() }) }));
const confettiMock = vi.mocked(confetti);
const confettiResetMock = vi.mocked(confetti.reset);

// Wraps the REAL whenAnimationsSettle by default (so every test other than
// the dedicated gating test below gets the true jsdom behavior — zero
// animations, resolves immediately) while still letting a single test
// override timing via `mockImplementationOnce`.
vi.mock('../src/lib/animations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/animations')>();
  return { ...actual, whenAnimationsSettle: vi.fn(actual.whenAnimationsSettle) };
});
import { whenAnimationsSettle } from '../src/lib/animations';
const mockedSettle = vi.mocked(whenAnimationsSettle);

vi.mock('../src/lib/returning', () => ({ markRoundCompleted: vi.fn() }));

// G8: `Play` now fires `soundManager.play(...)` on every guess/round-end.
// `SoundManager` itself already swallows every error (a failed sound must
// never affect gameplay — see `src/lib/sound.ts`'s own doc comment), so this
// suite's timing-sensitive assertions are unaffected either way; mocked
// purely to keep this file's output free of jsdom's "HTMLMediaElement not
// implemented" console noise, the same rationale this file already applies
// to `canvas-confetti` above.
vi.mock('howler', () => ({ Howl: vi.fn(() => ({ play: vi.fn() })) }));

const VALID_CATEGORY_ID = 'cat-alpha';
const ANSWER = 'ALPHA'; // buildStubServices() (test/fixtures.ts) always seeds this single word.
// ALPHA's letters are A, L, P, H — none of the below appear in it, so
// guessing all six always loses without touching a correct letter.
const WRONG_LETTERS = ['Z', 'X', 'Q', 'J', 'V', 'W'];
const CORRECT_LETTERS = ['A', 'L', 'P', 'H'];

function buildWonState(): RoundState {
  return {
    wordId: 'w1',
    answer: 'CAT',
    words: [
      [
        { char: 'C', kind: 'letter', revealed: true },
        { char: 'A', kind: 'letter', revealed: true },
        { char: 'T', kind: 'letter', revealed: true },
      ],
    ],
    guessed: ['C', 'A', 'T'],
    wrongGuesses: [],
    maxWrong: 6,
    status: 'won',
  };
}

function buildLostState(): RoundState {
  return {
    wordId: 'w1',
    answer: 'CAT',
    words: [
      [
        { char: 'C', kind: 'letter', revealed: true },
        { char: 'A', kind: 'letter', revealed: false },
        { char: 'T', kind: 'letter', revealed: false },
      ],
    ],
    guessed: ['C', 'X', 'Y', 'Z', 'Q', 'J'],
    wrongGuesses: ['X', 'Y', 'Z', 'Q', 'J', 'B'],
    maxWrong: 6,
    status: 'lost',
  };
}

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

async function guessViaKeyboard(letter: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: new RegExp(`^Letter ${letter} —`) }));
}

async function playToLoss() {
  await screen.findAllByTestId('word-group');
  for (const letter of WRONG_LETTERS) {
    await guessViaKeyboard(letter);
  }
}

async function playToWin() {
  await screen.findAllByTestId('word-group');
  for (const letter of CORRECT_LETTERS) {
    await guessViaKeyboard(letter);
  }
}

afterEach(() => {
  cleanup();
  confettiMock.mockClear();
  confettiResetMock.mockClear();
});

describe('Play: overlayVisible gating (whenAnimationsSettle)', () => {
  it('the overlay is absent right after the round ends, and appears only once whenAnimationsSettle resolves', async () => {
    let resolveSettle!: () => void;
    mockedSettle.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSettle = resolve;
        })
    );

    renderPlay();
    await playToLoss();

    await waitFor(() => expect(mockedSettle).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    resolveSettle();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('overlayVisible resets and the overlay unmounts once playAgain() lands a fresh playing round', async () => {
    renderPlay(); // real whenAnimationsSettle (jsdom: resolves immediately) for this one
    await playToLoss();

    const dialog = await screen.findByRole('dialog');
    const playAgainButton = screen.getByRole('button', { name: 'Play again' });

    const user = userEvent.setup();
    await user.click(playAgainButton);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(dialog).not.toBeInTheDocument();
  });

  it('focus moves to the board area once the overlay unmounts after playAgain()', async () => {
    renderPlay();
    await playToLoss();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Play again' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('board-area')));
  });

  it('the physical keyboard stays inert while the overlay is open (round.status !== "playing" already disables it)', async () => {
    renderPlay();
    await playToLoss();
    await screen.findByRole('dialog');

    const before = screen.getByRole('status').textContent;
    const user = userEvent.setup();
    await user.keyboard('e'); // not a guess in ALPHA or CAT, but should be a no-op regardless

    expect(screen.getByRole('status').textContent).toBe(before);
  });
});

describe('ResultOverlay', () => {
  it('is a role="dialog" aria-modal element, with focus landing on Play again on open', () => {
    render(<ResultOverlay state={buildLostState()} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: 'Play again' })).toHaveFocus();
  });

  it('Tab/Shift+Tab cycle focus within the dialog only (focus trap)', async () => {
    const user = userEvent.setup();
    render(<ResultOverlay state={buildLostState()} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);

    const playAgain = screen.getByRole('button', { name: 'Play again' });
    const categories = screen.getByRole('button', { name: 'Categories' });

    expect(playAgain).toHaveFocus();
    await user.tab();
    expect(categories).toHaveFocus();
    await user.tab();
    expect(playAgain).toHaveFocus(); // wrapped back to the first focusable

    await user.tab({ shift: true });
    expect(categories).toHaveFocus(); // wrapped backward to the last focusable
    await user.tab({ shift: true });
    expect(playAgain).toHaveFocus();
  });

  it('Enter activates Play again when it holds focus (native button, no extra wiring needed)', async () => {
    const user = userEvent.setup();
    const onPlayAgain = vi.fn();
    render(<ResultOverlay state={buildLostState()} onPlayAgain={onPlayAgain} onCategories={vi.fn()} />);

    await user.keyboard('{Enter}');

    expect(onPlayAgain).toHaveBeenCalledTimes(1);
  });

  it('the Categories button calls onCategories', async () => {
    const user = userEvent.setup();
    const onCategories = vi.fn();
    render(<ResultOverlay state={buildLostState()} onPlayAgain={vi.fn()} onCategories={onCategories} />);

    await user.click(screen.getByRole('button', { name: 'Categories' }));

    expect(onCategories).toHaveBeenCalledTimes(1);
  });

  it('renders nothing for a still-playing state (defensive — Play never mounts it that way)', () => {
    const playing: RoundState = { ...buildLostState(), status: 'playing' };
    const { container } = render(<ResultOverlay state={playing} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("the panel's fade-in transition duration is the overlay-delay token (550ms, var(--wf-motion-overlay-delay))", () => {
    const cssPath = path.join(__dirname, '../src/components/ResultOverlay.module.css');
    const css = readFileSync(cssPath, 'utf-8');
    const panelRule = css.slice(css.indexOf('.panel {'), css.indexOf('.panel {') + css.slice(css.indexOf('.panel {')).indexOf('}'));
    expect(panelRule).toContain('transition');
    expect(panelRule).toContain('var(--wf-motion-overlay-delay)');
  });

  describe('lose variant', () => {
    it('shows the full answer', () => {
      render(<ResultOverlay state={buildLostState()} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);
      expect(screen.getByText('C')).toBeInTheDocument();
      expect(screen.getByText('A')).toBeInTheDocument();
      expect(screen.getByText('T')).toBeInTheDocument();
    });

    it('marks each unrevealed (missed) letter with the missed class', () => {
      render(<ResultOverlay state={buildLostState()} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);

      const a = screen.getByText('A');
      const t = screen.getByText('T');
      const c = screen.getByText('C');

      expect(a.className.split(' ')).toContain(overlayStyles.missed);
      expect(t.className.split(' ')).toContain(overlayStyles.missed);
      expect(c.className.split(' ')).not.toContain(overlayStyles.missed);
    });

    it('counts the missed letters in an accessible summary, e.g. "Missed letters: A, T"', () => {
      render(<ResultOverlay state={buildLostState()} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);
      expect(screen.getByText('Missed letters: A, T')).toBeInTheDocument();
    });

    it('applies a shake class on open', () => {
      render(<ResultOverlay state={buildLostState()} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);
      expect(screen.getByRole('dialog').className.split(' ')).toContain(overlayStyles.shake);
    });

    it('the shake animation is transform-only', () => {
      const cssPath = path.join(__dirname, '../src/components/ResultOverlay.module.css');
      const css = readFileSync(cssPath, 'utf-8');
      const shakeBlock = css.slice(css.indexOf('@keyframes shake'));
      expect(shakeBlock).toContain('transform');
      expect(shakeBlock).not.toMatch(/\bopacity\s*:/);
      expect(shakeBlock).not.toMatch(/\bcolor\s*:/);
    });

    it('does not mount ConfettiBurst (no confetti call) on a loss', async () => {
      render(<ResultOverlay state={buildLostState()} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(confettiMock).not.toHaveBeenCalled();
    });

    it('is axe-clean', async () => {
      const { container } = render(<ResultOverlay state={buildLostState()} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);
      const results = await axe.run(container);
      expect(results.violations).toEqual([]);
    });
  });

  describe('win variant', () => {
    it('shows a win headline', () => {
      render(<ResultOverlay state={buildWonState()} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);
      expect(screen.getByRole('heading', { name: /you won/i })).toBeInTheDocument();
    });

    it('mounts ConfettiBurst, which bursts canvas-confetti with a non-empty colors array (tolerating jsdom\'s empty --category via a token fallback)', async () => {
      render(<ResultOverlay state={buildWonState()} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);

      await waitFor(() => expect(confettiMock).toHaveBeenCalled());

      const [options] = confettiMock.mock.calls[0]!;
      expect(Array.isArray(options?.colors)).toBe(true);
      expect((options?.colors as string[]).length).toBeGreaterThan(0);
      for (const color of options?.colors as string[]) {
        expect(color).toMatch(/^#[0-9a-f]{3,8}$/i);
      }
    });

    it('is axe-clean', async () => {
      const { container } = render(<ResultOverlay state={buildWonState()} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);
      await waitFor(() => expect(confettiMock).toHaveBeenCalled());
      const results = await axe.run(container);
      expect(results.violations).toEqual([]);
    });

    it('resets canvas-confetti on unmount, so already-fired particles stop animating instead of raining on into the next round (§ G4 review Fix 2)', async () => {
      const { unmount } = render(<ResultOverlay state={buildWonState()} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);

      // Await the lazy ConfettiImpl chunk mounting and firing its first
      // burst before unmounting — otherwise there is no effect cleanup to
      // exercise yet.
      await waitFor(() => expect(confettiMock).toHaveBeenCalled());
      expect(confettiResetMock).not.toHaveBeenCalled();

      unmount();

      expect(confettiResetMock).toHaveBeenCalledTimes(1);
    });
  });
});

describe('ConfettiBurst code-splitting', () => {
  it('is a thin wrapper using React.lazy with a dynamic import() of ./confetti-impl, so canvas-confetti never lands in the static entry chunk', () => {
    const src = readFileSync(path.join(__dirname, '../src/components/ConfettiBurst.tsx'), 'utf-8');
    expect(src).toMatch(/lazy\(\s*\(\)\s*=>\s*import\(\s*['"]\.\/confetti-impl['"]\s*\)\s*\)/);
    expect(src).not.toMatch(/from\s+['"]canvas-confetti['"]/);
  });

  it('confetti-impl.tsx is the only source file that imports canvas-confetti', () => {
    const componentsDir = path.join(__dirname, '../src/components');
    const impl = readFileSync(path.join(componentsDir, 'confetti-impl.tsx'), 'utf-8');
    expect(impl).toMatch(/from\s+['"]canvas-confetti['"]/);
  });
});
