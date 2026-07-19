import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { AccessibilityInfo, View } from 'react-native';
import { renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { userEvent } from '@testing-library/react-native';
import type { RoundState } from '@wordfall/game-core';
import { buildGuessAnnouncement, buildResultAnnouncement } from '../src/lib/announcements';
import { ServicesProvider } from '../src/lib/services';
import Play from '../app/play/[categoryId]';
import { buildStubServices } from './fixtures';

/**
 * Pure builder tests (§ H3b brief step 2) — ported verbatim from
 * apps/web/test/announcements.test.tsx (same fixture, same pinned exact
 * strings; only the import path and test-runner globals differ), proving
 * src/lib/announcements.ts's strings are byte-identical to web's.
 */
function roundState(overrides: Partial<RoundState>): RoundState {
  return {
    wordId: 'w-1',
    answer: 'STAR WARS',
    words: [
      [
        { char: 'S', kind: 'letter', revealed: false },
        { char: 'T', kind: 'letter', revealed: false },
        { char: 'A', kind: 'letter', revealed: false },
        { char: 'R', kind: 'letter', revealed: false },
      ],
      [
        { char: 'W', kind: 'letter', revealed: false },
        { char: 'A', kind: 'letter', revealed: false },
        { char: 'R', kind: 'letter', revealed: false },
        { char: 'S', kind: 'letter', revealed: false },
      ],
    ],
    guessed: [],
    wrongGuesses: [],
    maxWrong: 6,
    status: 'playing',
    ...overrides,
  };
}

describe('buildGuessAnnouncement', () => {
  it('correct: "Correct — A appears 2 times" (A appears twice in STAR WARS)', () => {
    const state = roundState({
      guessed: ['A'],
      words: [
        [
          { char: 'S', kind: 'letter', revealed: false },
          { char: 'T', kind: 'letter', revealed: false },
          { char: 'A', kind: 'letter', revealed: true },
          { char: 'R', kind: 'letter', revealed: false },
        ],
        [
          { char: 'W', kind: 'letter', revealed: false },
          { char: 'A', kind: 'letter', revealed: true },
          { char: 'R', kind: 'letter', revealed: false },
          { char: 'S', kind: 'letter', revealed: false },
        ],
      ],
    });

    expect(buildGuessAnnouncement('correct', 'A', state)).toBe('Correct — A appears 2 times');
  });

  it('correct, singular: "Correct — T appears 1 time" (T appears once in STAR WARS)', () => {
    const state = roundState({
      guessed: ['T'],
      words: [
        [
          { char: 'S', kind: 'letter', revealed: false },
          { char: 'T', kind: 'letter', revealed: true },
          { char: 'A', kind: 'letter', revealed: false },
          { char: 'R', kind: 'letter', revealed: false },
        ],
        [
          { char: 'W', kind: 'letter', revealed: false },
          { char: 'A', kind: 'letter', revealed: false },
          { char: 'R', kind: 'letter', revealed: false },
          { char: 'S', kind: 'letter', revealed: false },
        ],
      ],
    });

    expect(buildGuessAnnouncement('correct', 'T', state)).toBe('Correct — T appears 1 time');
  });

  it('wrong: "Wrong — 3 lives left" (maxWrong 6, 3 wrong guesses so far)', () => {
    const state = roundState({ wrongGuesses: ['Q', 'Z', 'X'] });

    expect(buildGuessAnnouncement('wrong', 'X', state)).toBe('Wrong — 3 lives left');
  });

  it('wrong, singular: "Wrong — 1 life left" (maxWrong 6, 5 wrong guesses so far)', () => {
    const state = roundState({ wrongGuesses: ['Q', 'Z', 'X', 'B', 'C'] });

    expect(buildGuessAnnouncement('wrong', 'C', state)).toBe('Wrong — 1 life left');
  });

  it('duplicate: "Already guessed A"', () => {
    const state = roundState({ guessed: ['A'] });

    expect(buildGuessAnnouncement('duplicate', 'A', state)).toBe('Already guessed A');
  });

  it('ignored: no announcement (empty string) — not a real player-facing outcome', () => {
    const state = roundState({});

    expect(buildGuessAnnouncement('ignored', '1', state)).toBe('');
  });
});

describe('buildResultAnnouncement', () => {
  it('won: "You won! The word was STAR WARS"', () => {
    const state = roundState({ status: 'won' });

    expect(buildResultAnnouncement(state)).toBe('You won! The word was STAR WARS');
  });

  it('lost: "Out of lives. The word was STAR WARS"', () => {
    const state = roundState({ status: 'lost' });

    expect(buildResultAnnouncement(state)).toBe('Out of lives. The word was STAR WARS');
  });

  it('playing: no result announcement yet (empty string)', () => {
    const state = roundState({ status: 'playing' });

    expect(buildResultAnnouncement(state)).toBe('');
  });
});

/**
 * Play-wiring integration (§ H3b brief step 2: "announcements:
 * AccessibilityInfo.announceForAccessibility spied — called with exact
 * built strings per outcome incl. win/lose routing, port G3b's outcome
 * derivation via pure guessLetter re-run"). Lives in this file, not a new
 * play-screen-shaped test file, per the H3b brief's file discipline (only
 * `test/{gallows,announcements,cascade,device-tier}.test.tsx` are new files
 * this task may add) — a minimal local `renderRouter()` harness mirroring
 * `test/play-screen.test.tsx`'s own (that file is H3a's, outside this
 * task's touched-files list, so its harness can't be imported/reused
 * directly; duplicated here at the minimum needed for this file's own
 * assertions). See that file's comment for the two documented
 * `expo-router/testing-library` rough edges relied on here too:
 * `renderRouter()`'s return must be awaited, and it leaves fake timers
 * installed afterward.
 */
jest.mock('../src/lib/returning', () => ({
  markRoundCompleted: jest.fn(),
  hasCompletedRound: jest.fn(),
}));

const VALID_CATEGORY_ID = 'cat-alpha'; // buildStubServices() (test/fixtures.ts) seeds exactly this one category/word.
const ANSWER = 'ALPHA';

async function renderPlay(categoryId: string) {
  const services = buildStubServices();
  return renderRouter(
    {
      'play/[categoryId]': () => (
        <ServicesProvider services={services}>
          <Play />
        </ServicesProvider>
      ),
      categories: () => <View testID="categories-screen" />,
    },
    { initialUrl: `/play/${categoryId}` }
  );
}

async function guessViaKeyboard(letter: string) {
  const user = userEvent.setup();
  await user.press(screen.getByRole('button', { name: new RegExp(`^Letter ${letter} —`) }));
}

describe('Play wiring: guess/result announcements via AccessibilityInfo.announceForAccessibility', () => {
  afterEach(() => {
    jest.useRealTimers(); // see test/play-screen.test.tsx's file comment for why renderRouter() needs this after every use.
    jest.restoreAllMocks();
  });

  it('a correct guess (round keeps playing) announces the guess string, not the result string', async () => {
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);

    await renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    await guessViaKeyboard('A'); // ALPHA has 2 As, round keeps playing

    expect(announceSpy).toHaveBeenCalledWith('Correct — A appears 2 times');
  });

  it('a wrong guess (round keeps playing) announces the wrong-guess string', async () => {
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);

    await renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    await guessViaKeyboard('Z'); // not in ALPHA

    expect(announceSpy).toHaveBeenCalledWith('Wrong — 5 lives left');
  });

  it('a correct guess that WINS the round announces the win string instead of the guess string', async () => {
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);

    await renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    // ALPHA's unique letters are A, L, P, H — guess all but the last first.
    for (const letter of ['A', 'L', 'P']) {
      await guessViaKeyboard(letter);
    }
    announceSpy.mockClear();

    await guessViaKeyboard('H'); // completes the word

    await waitFor(() => expect(announceSpy).toHaveBeenCalledWith(`You won! The word was ${ANSWER}`));
    expect(announceSpy).not.toHaveBeenCalledWith(expect.stringContaining('Correct —'));
  });

  it('a wrong guess that LOSES the round (out of lives) announces the loss string instead of the wrong-guess string', async () => {
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);

    await renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    // maxWrong is 6 — 5 wrong guesses keep the round alive, the 6th ends it.
    for (const letter of ['B', 'C', 'D', 'E', 'F']) {
      await guessViaKeyboard(letter);
    }
    announceSpy.mockClear();

    await guessViaKeyboard('G'); // 6th wrong guess — out of lives

    await waitFor(() => expect(announceSpy).toHaveBeenCalledWith(`Out of lives. The word was ${ANSWER}`));
    expect(announceSpy).not.toHaveBeenCalledWith(expect.stringContaining('Wrong —'));
  });
});
