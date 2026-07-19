import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import type { RoundState } from '@wordfall/game-core';
import { KeyValueStatsStore, MemoryKeyValue, type CategoryStats, type StatsStore } from '@wordfall/content-client';
import { RevealLetterButton } from '../src/components/RevealLetterButton';
import { StreakBadge } from '../src/components/StreakBadge';
import { ResultOverlay } from '../src/components/ResultOverlay';
import { ServicesProvider } from '../src/lib/services';
import type { Services } from '../src/lib/services';
import Play from '../app/play/[categoryId]';
import { buildStubServices } from './fixtures';

// Play only needs markRoundCompleted from this module — mocked the same way
// test/play-screen.test.tsx and test/announcements.test.tsx (H3a/H3b, outside
// this task's touched-files list) already mock it, so these tests control
// exactly when it's considered "called" without touching a real (or
// in-memory-fallback) MmkvKeyValue.
jest.mock('../src/lib/returning', () => ({
  markRoundCompleted: jest.fn(),
  hasCompletedRound: jest.fn(),
}));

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

function flattenStyle(style: unknown): Record<string, unknown> {
  return (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;
}

describe('RevealLetterButton — prop-driven rendering', () => {
  it('renders "Reveal a letter" as an accessible button, enabled while playing and unused', async () => {
    await render(<RevealLetterButton round={roundState({})} hintUsed={false} onHint={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'Reveal a letter' })).toBeEnabled();
  });

  it('disabled once hintUsed is true', async () => {
    await render(<RevealLetterButton round={roundState({})} hintUsed onHint={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'Reveal a letter' })).toBeDisabled();
  });

  it('disabled once the round has already ended, even if hintUsed is still false', async () => {
    await render(<RevealLetterButton round={roundState({ status: 'won' })} hintUsed={false} onHint={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'Reveal a letter' })).toBeDisabled();
  });

  it('meets the >=44pt minimum touch target', async () => {
    await render(<RevealLetterButton round={roundState({})} hintUsed={false} onHint={jest.fn()} />);

    const style = flattenStyle(screen.getByRole('button', { name: 'Reveal a letter' }).props.style);
    expect(style.minWidth).toBeGreaterThanOrEqual(44);
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
  });

  it('pressing it while enabled calls onHint()', async () => {
    const user = userEvent.setup();
    const onHint = jest.fn();
    await render(<RevealLetterButton round={roundState({})} hintUsed={false} onHint={onHint} />);

    await user.press(screen.getByRole('button', { name: 'Reveal a letter' }));

    expect(onHint).toHaveBeenCalledTimes(1);
  });

  it('pressing it while disabled does not call onHint() (UI-level no-op, same discipline as a disabled KeyCap)', async () => {
    const user = userEvent.setup();
    const onHint = jest.fn();
    await render(<RevealLetterButton round={roundState({})} hintUsed onHint={onHint} />);

    await user.press(screen.getByRole('button', { name: 'Reveal a letter' }));

    expect(onHint).not.toHaveBeenCalled();
  });
});

/**
 * Play-wiring integration — real `useGameRound` (via the actual `Play`
 * route), not a fake, per this task's ground truth ("real hook over fakes
 * for the hint flow"). Mirrors test/play-screen.test.tsx's and
 * test/announcements.test.tsx's own `renderRouter()` harness (H3a/H3b,
 * outside this task's touched-files list, so duplicated here at the minimum
 * needed) — same two documented `expo-router/testing-library` rough edges
 * apply: `renderRouter()`'s return must be awaited, and it leaves fake
 * timers installed afterward.
 *
 * `deterministicServices()` overrides `buildStubServices()`'s (unset,
 * `Math.random`-backed) `rand` with `() => 0` — `revealHintLetter` (§3
 * game-core) picks `candidates[Math.floor(rand() * candidates.length)]`, so
 * `rand=0` always picks the alphabetically-first still-unrevealed letter.
 * `buildStubServices()` seeds exactly one category ("cat-alpha")/word
 * ("ALPHA", hint "clue-alpha") — ALPHA's unique letters, sorted, are
 * A, H, L, P.
 */
function deterministicServices(): Services {
  return { ...buildStubServices(), rand: () => 0 };
}

const VALID_CATEGORY_ID = 'cat-alpha';
const ANSWER = 'ALPHA';

async function renderPlay(services: Services = deterministicServices()) {
  const rendered = await renderRouter(
    {
      'play/[categoryId]': () => (
        <ServicesProvider services={services}>
          <Play />
        </ServicesProvider>
      ),
      categories: () => <View testID="categories-screen" />,
    },
    { initialUrl: `/play/${VALID_CATEGORY_ID}` }
  );
  return { rendered, services };
}

async function guessViaKeyboard(letter: string) {
  const user = userEvent.setup();
  await user.press(screen.getByRole('button', { name: new RegExp(`^Letter ${letter} —`) }));
}

async function pressHint() {
  const user = userEvent.setup();
  await user.press(screen.getByRole('button', { name: 'Reveal a letter' }));
}

describe('RevealLetterButton — wired in Play via the real useGameRound hook', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('pressing it reveals the deterministic first candidate letter (A) and correctly marks it on the keyboard', async () => {
    await renderPlay();
    await screen.findAllByTestId('word-group');

    await pressHint();

    expect(await screen.findByRole('button', { name: 'Letter A — correct' })).toBeOnTheScreen();
  });

  it('disables itself once used — never re-arms for a second hint this round', async () => {
    await renderPlay();
    await screen.findAllByTestId('word-group');

    await pressHint();

    expect(screen.getByRole('button', { name: 'Reveal a letter' })).toBeDisabled();
    // L, P, H are all still unrevealed — only the single A hint fired.
    expect(screen.getByRole('button', { name: 'Letter L — not yet guessed' })).toBeOnTheScreen();
  });

  it('announces the exact hint string "Hint — A revealed"', async () => {
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await renderPlay();
    await screen.findAllByTestId('word-group');

    await pressHint();

    expect(announceSpy).toHaveBeenCalledWith('Hint — A revealed');
  });

  it('disables once the round ends via ordinary guesses (out of lives) — wired only while playing', async () => {
    await renderPlay();
    await screen.findAllByTestId('word-group');

    // maxWrong is 6 — the 6th wrong guess ends the round, and by the time
    // this resolves the ResultOverlay (H4) has ALREADY settled and pulled
    // `game-area` (this button included) out of the accessibility tree
    // (`importantForAccessibility="no-hide-descendants"`) — real (unmocked)
    // reanimated resolves fast enough under this suite's userEvent/act
    // flushing that there's no observable window in between. `getByRole`
    // would no longer find the button at all without `includeHiddenElements`
    // — this only needs to prove the underlying element is disabled, not
    // that it's currently reachable by a screen reader (H4 already covers
    // that hiding behavior; this task doesn't touch that logic).
    for (const letter of ['B', 'C', 'D', 'E', 'F', 'G']) {
      await guessViaKeyboard(letter);
    }

    expect(screen.getByRole('button', { name: 'Reveal a letter', includeHiddenElements: true })).toBeDisabled();
  });

  it('a hint that reveals the LAST unrevealed letter wins the round and announces the result string, not the hint string', async () => {
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await renderPlay();
    await screen.findAllByTestId('word-group');

    // Guess every unique letter except A first, so the hint's only remaining
    // candidate (still deterministic under rand=0 regardless of set size) is A.
    for (const letter of ['L', 'P', 'H']) {
      await guessViaKeyboard(letter);
    }
    announceSpy.mockClear();

    await pressHint();

    await waitFor(() => expect(announceSpy).toHaveBeenCalledWith(`You won! The word was ${ANSWER}`));
    expect(announceSpy).not.toHaveBeenCalledWith(expect.stringContaining('Hint —'));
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
      record: jest.fn(async () => undefined),
      resetAll: jest.fn(async () => undefined),
    };

    await render(<StreakBadge stats={stats} categoryId="cat-x" />);
    expect(screen.queryByText(/Streak:/)).toBeNull();

    // Wrapped in `act()` — resolving here triggers StreakBadge's `setRecord`
    // asynchronously (a microtask outside any pending `userEvent`/`render`
    // act scope), which React otherwise (correctly) warns is state updated
    // outside of `act()`.
    await act(async () => {
      resolveGet({ played: 10, won: 8, streak: 3, bestStreak: 7 });
    });
    await waitFor(() => expect(screen.getByText('Streak: 3 · Best: 7')).toBeOnTheScreen());
  });

  // M3-1 fix-pack: `.catch` fallbacks-to-defaults sweep (final review of
  // Workstream H) — a rejected `stats.get()` leaves `record` at its
  // already-`null` reset, so the badge simply stays hidden rather than
  // throwing into the win overlay it mounts inside.
  it('a rejected stats.get() renders nothing — hides the badge rather than throwing', async () => {
    const stats: StatsStore = {
      get: () => Promise.reject(new Error('storage unavailable')),
      record: jest.fn(async () => undefined),
      resetAll: jest.fn(async () => undefined),
    };

    await render(<StreakBadge stats={stats} categoryId="cat-x" />);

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

    await render(<StreakBadge stats={stats} categoryId="cat-x" />);

    const text = await screen.findByText('Streak: 3 · Best: 7');
    expect(text).toBeOnTheScreen();
    expect(screen.getByLabelText('Streak: 3 · Best: 7')).toBeOnTheScreen();
  });

  it('re-fetches when categoryId changes, rather than sticking with the first category read', async () => {
    const stats = new KeyValueStatsStore(new MemoryKeyValue());
    await stats.record('cat-a', true); // streak 1, best 1
    await stats.record('cat-b', true);
    await stats.record('cat-b', true); // streak 2, best 2

    const utils = await render(<StreakBadge stats={stats} categoryId="cat-a" />);
    await screen.findByText('Streak: 1 · Best: 1');

    // `act()`-wrapped — the rerender's own effect re-fetches asynchronously,
    // and its `setRecord` would otherwise land outside any tracked act scope.
    await act(async () => {
      utils.rerender(<StreakBadge stats={stats} categoryId="cat-b" />);
    });

    await waitFor(() => expect(screen.getByText('Streak: 2 · Best: 2')).toBeOnTheScreen());
  });
});

describe('StreakBadge wired into ResultOverlay win slot (H7 fills H4 empty slot)', () => {
  it('renders the seeded streak inside testID="streak-badge-slot" on a win, given stats+categoryId', async () => {
    const stats = new KeyValueStatsStore(new MemoryKeyValue());
    await stats.record('cat-x', true); // streak 1, best 1

    await render(
      <ResultOverlay
        state={roundState({ status: 'won' })}
        onPlayAgain={jest.fn()}
        onCategories={jest.fn()}
        stats={stats}
        categoryId="cat-x"
      />
    );

    const slot = await screen.findByTestId('streak-badge-slot');
    expect(await screen.findByText('Streak: 1 · Best: 1')).toBeOnTheScreen();
    expect(slot.children.length).toBeGreaterThan(0);
  });

  it('stays an empty slot on a win when stats/categoryId are omitted (pre-H7 callers keep their old behavior)', async () => {
    await render(<ResultOverlay state={roundState({ status: 'won' })} onPlayAgain={jest.fn()} onCategories={jest.fn()} />);

    const slot = screen.getByTestId('streak-badge-slot');
    expect(slot.children).toHaveLength(0);
  });
});
