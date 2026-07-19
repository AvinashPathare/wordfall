import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { RoundState } from '@wordfall/game-core';
import { KeyValueStatsStore, MemoryKeyValue, type CategoryStats, type StatsStore } from '@wordfall/content-client';
import { RevealLetterButton } from '../src/components/RevealLetterButton';
import { StreakBadge } from '../src/components/StreakBadge';
import { ResultOverlay } from '../src/components/ResultOverlay';
import { ServicesProvider } from '../src/app/services';
import type { Services } from '../src/app/services';
import { Play } from '../src/screens/Play';
import { buildStubServices } from './fixtures';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buttonCssPath = path.join(__dirname, '../src/components/RevealLetterButton.module.css');

// Play only needs markRoundCompleted from this module — mocked the same way
// play-screen.test.tsx/overlay.test.tsx (outside this task's touched-files
// list) already mock it, so these tests control exactly when it's
// considered "called" without touching a real IndexedDB.
vi.mock('../src/lib/returning', () => ({ markRoundCompleted: vi.fn() }));

// `canvas-confetti` creates its own <canvas> + 2D context, which jsdom
// doesn't implement — mocked the same way overlay.test.tsx already mocks it
// (a real DOM API gap, not something specific to this suite): rendering a
// won `ResultOverlay`/`Play` win state below also mounts `ConfettiBurst`'s
// real dynamic-import chunk, which this suite doesn't otherwise care about.
vi.mock('canvas-confetti', () => ({ default: Object.assign(vi.fn(), { reset: vi.fn() }) }));

// G8: the "wired in Play" suite below drives real guesses/hints through the
// real `useGameRound` hook, which now fires `soundManager.play(...)` on
// every guess/round-end. `SoundManager` itself already swallows every error
// (a failed sound must never affect gameplay — see `src/lib/sound.ts`'s own
// doc comment), so this suite's assertions are unaffected either way; mocked
// purely to keep this file's output free of jsdom's "HTMLMediaElement not
// implemented" console noise, the same rationale as the `canvas-confetti`
// mock above.
vi.mock('howler', () => ({ Howl: vi.fn(() => ({ play: vi.fn() })) }));

function roundState(overrides: Partial<RoundState>): RoundState {
  return {
    wordId: 'w-1',
    answer: 'ALPHA',
    words: [
      [
        { char: 'A', kind: 'letter', revealed: false },
        { char: 'L', kind: 'letter', revealed: false },
        { char: 'P', kind: 'letter', revealed: false },
        { char: 'H', kind: 'letter', revealed: false },
        { char: 'A', kind: 'letter', revealed: false },
      ],
    ],
    guessed: [],
    wrongGuesses: [],
    maxWrong: 6,
    status: 'playing',
    ...overrides,
  };
}

describe('RevealLetterButton — prop-driven rendering', () => {
  it('renders "Reveal a letter" as an accessible button, enabled while playing and unused', () => {
    render(<RevealLetterButton round={roundState({})} hintUsed={false} onHint={vi.fn()} onAnnounce={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Reveal a letter' })).toBeEnabled();
  });

  it('disabled once hintUsed is true', () => {
    render(<RevealLetterButton round={roundState({})} hintUsed onHint={vi.fn()} onAnnounce={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Reveal a letter' })).toBeDisabled();
  });

  it('disabled once the round has already ended, even if hintUsed is still false', () => {
    render(
      <RevealLetterButton round={roundState({ status: 'won' })} hintUsed={false} onHint={vi.fn()} onAnnounce={vi.fn()} />
    );

    expect(screen.getByRole('button', { name: 'Reveal a letter' })).toBeDisabled();
  });

  it('meets the >=44px minimum touch target in the module CSS', () => {
    const css = readFileSync(buttonCssPath, 'utf-8');
    expect(css).toContain('min-width: 44px');
    expect(css).toContain('min-height: 44px');
  });

  it('is axe-clean, enabled or disabled', async () => {
    const { container: enabled } = render(
      <RevealLetterButton round={roundState({})} hintUsed={false} onHint={vi.fn()} onAnnounce={vi.fn()} />
    );
    expect((await axe.run(enabled)).violations).toEqual([]);

    const { container: disabled } = render(
      <RevealLetterButton round={roundState({})} hintUsed onHint={vi.fn()} onAnnounce={vi.fn()} />
    );
    expect((await axe.run(disabled)).violations).toEqual([]);
  });

  it('clicking it while enabled calls onHint()', async () => {
    const user = userEvent.setup();
    const onHint = vi.fn();
    render(<RevealLetterButton round={roundState({})} hintUsed={false} onHint={onHint} onAnnounce={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Reveal a letter' }));

    expect(onHint).toHaveBeenCalledTimes(1);
  });

  it('clicking it while disabled does not call onHint() (UI-level no-op, same discipline as a disabled KeyCap)', async () => {
    const user = userEvent.setup();
    const onHint = vi.fn();
    render(<RevealLetterButton round={roundState({})} hintUsed onHint={onHint} onAnnounce={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Reveal a letter' }));

    expect(onHint).not.toHaveBeenCalled();
  });
});

/**
 * Play-wiring integration — real `useGameRound` (via the actual `Play`
 * screen), not a fake, mirroring apps/mobile's own equivalent suite ("real
 * hook over fakes for the hint flow"). `deterministicServices()` overrides
 * `buildStubServices()`'s (unset, `Math.random`-backed) `rand` with `() =>
 * 0` — `revealHintLetter` (§3 game-core) picks
 * `candidates[Math.floor(rand() * candidates.length)]`, so `rand=0` always
 * picks the alphabetically-first still-unrevealed letter.
 * `buildStubServices()` seeds exactly one category ("cat-alpha")/word
 * ("ALPHA", hint "clue-alpha") — ALPHA's unique letters, sorted, are A, H,
 * L, P.
 */
function deterministicServices(): Services {
  return { ...buildStubServices(), rand: () => 0 };
}

const VALID_CATEGORY_ID = 'cat-alpha';
const ANSWER = 'ALPHA';

function renderPlay(services: Services = deterministicServices()) {
  const router = createMemoryRouter(
    [
      { path: '/play/:categoryId', element: <Play /> },
      { path: '/categories', element: <div data-testid="categories-screen">Categories</div> },
    ],
    { initialEntries: [`/play/${VALID_CATEGORY_ID}`] }
  );

  return render(
    <ServicesProvider services={services}>
      <RouterProvider router={router} />
    </ServicesProvider>
  );
}

async function guessViaKeyboard(letter: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: new RegExp(`^Letter ${letter} —`) }));
}

async function pressHint() {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Reveal a letter' }));
}

describe('RevealLetterButton — wired in Play via the real useGameRound hook', () => {
  it('clicking it reveals the deterministic first candidate letter (A) and correctly marks it on the keyboard', async () => {
    renderPlay();
    await screen.findAllByTestId('word-group');

    await pressHint();

    expect(await screen.findByRole('button', { name: 'Letter A — correct' })).toBeInTheDocument();
  });

  it('disables itself once used — never re-arms for a second hint this round', async () => {
    renderPlay();
    await screen.findAllByTestId('word-group');

    await pressHint();

    expect(screen.getByRole('button', { name: 'Reveal a letter' })).toBeDisabled();
    // L, P, H are all still unrevealed — only the single A hint fired.
    expect(screen.getByRole('button', { name: 'Letter L — not yet guessed' })).toBeInTheDocument();
  });

  it('announces the exact hint string "Hint — A revealed"', async () => {
    renderPlay();
    await screen.findAllByTestId('word-group');

    await pressHint();

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Hint — A revealed'));
  });

  it('disables once the round ends via ordinary guesses (out of lives) — wired only while playing', async () => {
    renderPlay();
    await screen.findAllByTestId('word-group');

    // maxWrong is 6 — the 6th wrong guess ends the round.
    for (const letter of ['B', 'C', 'D', 'E', 'F', 'G']) {
      await guessViaKeyboard(letter);
    }

    await waitFor(() => expect(screen.getByRole('button', { name: 'Reveal a letter' })).toBeDisabled());
  });

  it('a hint that reveals the LAST unrevealed letter wins the round and announces the result string, not the hint string', async () => {
    renderPlay();
    await screen.findAllByTestId('word-group');

    // Guess every unique letter except A first, so the hint's only remaining
    // candidate (still deterministic under rand=0 regardless of set size) is A.
    for (const letter of ['L', 'P', 'H']) {
      await guessViaKeyboard(letter);
    }

    await pressHint();

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(`You won! The word was ${ANSWER}`));
    expect(screen.getByRole('status')).not.toHaveTextContent(/Hint —/);
  });
});

describe('StreakBadge — isolated (fake/real stats store, no Play/router)', () => {
  it('renders nothing while stats.get() is still in-flight', async () => {
    let resolveGet!: (value: CategoryStats) => void;
    const pending = new Promise<CategoryStats>((resolve) => {
      resolveGet = resolve;
    });
    const stats: StatsStore = {
      get: () => pending,
      record: vi.fn(async () => undefined),
      resetAll: vi.fn(async () => undefined),
    };

    render(<StreakBadge stats={stats} categoryId="cat-x" />);
    expect(screen.queryByText(/Streak:/)).toBeNull();

    resolveGet({ played: 10, won: 8, streak: 3, bestStreak: 7 });
    await waitFor(() => expect(screen.getByText('Streak: 3 · Best: 7')).toBeInTheDocument());
  });

  it('a rejected stats.get() renders nothing — hides the badge rather than throwing', async () => {
    const stats: StatsStore = {
      get: () => Promise.reject(new Error('storage unavailable')),
      record: vi.fn(async () => undefined),
      resetAll: vi.fn(async () => undefined),
    };

    render(<StreakBadge stats={stats} categoryId="cat-x" />);

    await waitFor(() => expect(screen.queryByText(/Streak:/)).toBeNull());
  });

  it('renders the exact "Streak: 3 · Best: 7" text with a matching accessible label, over a real seeded KeyValueStatsStore', async () => {
    const stats = new KeyValueStatsStore(new MemoryKeyValue());
    // 7 wins (streak 7, best 7) -> 1 loss (streak 0, best 7) -> 3 wins (streak 3, best still 7).
    for (let i = 0; i < 7; i += 1) {
      await stats.record('cat-x', true);
    }
    await stats.record('cat-x', false);
    for (let i = 0; i < 3; i += 1) {
      await stats.record('cat-x', true);
    }

    render(<StreakBadge stats={stats} categoryId="cat-x" />);

    const text = await screen.findByText('Streak: 3 · Best: 7');
    expect(text).toBeInTheDocument();
    expect(screen.getByLabelText('Streak: 3 · Best: 7')).toBeInTheDocument();
  });

  it('re-fetches when categoryId changes, rather than sticking with the first category read', async () => {
    const stats = new KeyValueStatsStore(new MemoryKeyValue());
    await stats.record('cat-a', true); // streak 1, best 1
    await stats.record('cat-b', true);
    await stats.record('cat-b', true); // streak 2, best 2

    const utils = render(<StreakBadge stats={stats} categoryId="cat-a" />);
    await screen.findByText('Streak: 1 · Best: 1');

    utils.rerender(<StreakBadge stats={stats} categoryId="cat-b" />);

    await waitFor(() => expect(screen.getByText('Streak: 2 · Best: 2')).toBeInTheDocument());
  });
});

describe('StreakBadge wired into ResultOverlay win slot (G7 fills G4 empty slot)', () => {
  it('renders the seeded streak inside data-testid="streak-badge-slot" on a win, given stats+categoryId', async () => {
    const stats = new KeyValueStatsStore(new MemoryKeyValue());
    await stats.record('cat-x', true); // streak 1, best 1

    const { container } = render(
      <ResultOverlay
        state={roundState({ status: 'won' })}
        onPlayAgain={vi.fn()}
        onCategories={vi.fn()}
        stats={stats}
        categoryId="cat-x"
      />
    );

    const slot = await screen.findByTestId('streak-badge-slot');
    expect(await screen.findByText('Streak: 1 · Best: 1')).toBeInTheDocument();
    expect(slot.children.length).toBeGreaterThan(0);

    expect((await axe.run(container)).violations).toEqual([]);
  });

  it('stays an empty slot on a win when stats/categoryId are omitted (pre-G7 callers keep their old behavior)', () => {
    render(<ResultOverlay state={roundState({ status: 'won' })} onPlayAgain={vi.fn()} onCategories={vi.fn()} />);

    const slot = screen.getByTestId('streak-badge-slot');
    expect(slot.children).toHaveLength(0);
  });
});
