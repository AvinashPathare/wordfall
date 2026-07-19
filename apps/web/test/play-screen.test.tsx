import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ServicesProvider } from '../src/app/services';
import type { Services } from '../src/app/services';
import { Play } from '../src/screens/Play';
import { usePhysicalKeyboard } from '../src/lib/physical-keyboard';
import { buildStubServices, FakeAnalytics } from './fixtures';

// Play only needs markRoundCompleted from this module — mocked the same way
// splash.test.tsx mocks it, so tests control exactly when it's considered
// "called" without touching real IndexedDB.
vi.mock('../src/lib/returning', () => ({
  markRoundCompleted: vi.fn(),
}));

// G8: `Play` now fires `soundManager.play(...)` on every guess/round-end.
// `SoundManager` itself already swallows every error (a failed sound must
// never affect gameplay — see `src/lib/sound.ts`'s own doc comment), so this
// suite's assertions are unaffected either way; mocked purely to keep this
// file's output free of jsdom's "HTMLMediaElement not implemented" console
// noise, the same rationale overlay.test.tsx already applies to
// `canvas-confetti`.
vi.mock('howler', () => ({ Howl: vi.fn(() => ({ play: vi.fn() })) }));

import { markRoundCompleted } from '../src/lib/returning';

const mockedMarkRoundCompleted = vi.mocked(markRoundCompleted);

// buildStubServices() (test/fixtures.ts, shared with G1) always seeds exactly
// one category ("cat-alpha", color #113355) with exactly one word ("ALPHA",
// hint "clue-alpha") — enough to exercise every Play behavior below without
// this test file needing its own snapshot builder.
const VALID_CATEGORY_ID = 'cat-alpha';
const CATEGORY_COLOR = '#113355';
const ANSWER = 'ALPHA';

function renderPlay(categoryId: string, services: Services = buildStubServices()) {
  const router = createMemoryRouter(
    [
      { path: '/play/:categoryId', element: <Play /> },
      { path: '/categories', element: <div data-testid="categories-screen">Categories</div> },
    ],
    { initialEntries: [`/play/${categoryId}`] }
  );

  const utils = render(
    <ServicesProvider services={services}>
      <RouterProvider router={router} />
    </ServicesProvider>
  );

  return { router, services, ...utils };
}

async function guessViaKeyboard(letter: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: new RegExp(`^Letter ${letter} —`) }));
}

describe('Play screen', () => {
  it('renders the board, keyboard, hearts, and hint line for a started round', async () => {
    renderPlay(VALID_CATEGORY_ID);

    const groups = await screen.findAllByTestId('word-group');
    expect(groups).toHaveLength(1); // "ALPHA" is a single word/group

    expect(screen.getByRole('group', { name: 'Keyboard' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '6 of 6 lives remaining' })).toBeInTheDocument();
    expect(screen.getByText('Hint: clue-alpha')).toBeInTheDocument();
  });

  it('guessing via the on-screen keyboard flows to guess()', async () => {
    renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    await guessViaKeyboard('A');

    expect(await screen.findByRole('button', { name: 'Letter A — correct' })).toBeInTheDocument();
  });

  it('guessing via physical keydown also flows to guess()', async () => {
    const user = userEvent.setup();
    renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    await user.keyboard('l');

    expect(await screen.findByRole('button', { name: 'Letter L — correct' })).toBeInTheDocument();
  });

  it('livesLeft drives LivesHearts: a wrong guess drains one filled heart', async () => {
    renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    expect(screen.getByRole('img', { name: '6 of 6 lives remaining' })).toBeInTheDocument();

    await guessViaKeyboard('Z'); // not in ALPHA

    expect(await screen.findByRole('img', { name: '5 of 6 lives remaining' })).toBeInTheDocument();
  });

  it('redirects to /categories for an unknown :categoryId', async () => {
    renderPlay('does-not-exist');

    expect(await screen.findByTestId('categories-screen')).toBeInTheDocument();
  });

  it('applies the opened category color as --category on the screen root', async () => {
    renderPlay(VALID_CATEGORY_ID);

    const root = await screen.findByTestId('play-screen');
    await waitFor(() => expect(root.style.getPropertyValue('--category')).toBe(CATEGORY_COLOR));
  });

  it('unmounting mid-round calls abandon(), firing round_end "abandoned"', async () => {
    const services = buildStubServices();
    const { unmount } = renderPlay(VALID_CATEGORY_ID, services);
    await screen.findAllByTestId('word-group');

    unmount();

    const analytics = services.analytics as FakeAnalytics;
    expect(analytics.events).toContainEqual(expect.objectContaining({ name: 'round_end', result: 'abandoned' }));
  });

  it('calls markRoundCompleted() once the round reaches "won"', async () => {
    renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    // ALPHA's unique letters are A, L, P, H.
    for (const letter of ['A', 'L', 'P', 'H']) {
      await guessViaKeyboard(letter);
    }

    await waitFor(() => expect(mockedMarkRoundCompleted).toHaveBeenCalledTimes(1));
  });

  it('does not expose data-answer when VITE_E2E is unset', async () => {
    renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    expect(screen.getByTestId('play-screen')).not.toHaveAttribute('data-answer');
  });

  it('exposes data-answer with the round answer only when VITE_E2E === "1"', async () => {
    vi.stubEnv('VITE_E2E', '1');

    renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    expect(screen.getByTestId('play-screen')).toHaveAttribute('data-answer', ANSWER);

    vi.unstubAllEnvs();
  });

  it('is axe-clean', async () => {
    const { container } = renderPlay(VALID_CATEGORY_ID);
    await screen.findAllByTestId('word-group');

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});

describe('usePhysicalKeyboard', () => {
  function Harness({ enabled }: { enabled: boolean }) {
    const [letters, setLetters] = useState<string[]>([]);
    usePhysicalKeyboard((letter) => setLetters((prev) => [...prev, letter]), { enabled });
    return <div data-testid="letters">{letters.join(',')}</div>;
  }

  it('a plain letter keydown calls onLetter with the uppercased letter', async () => {
    const user = userEvent.setup();
    render(<Harness enabled />);

    await user.keyboard('a');

    expect(screen.getByTestId('letters')).toHaveTextContent('A');
  });

  it('ignores key repeats', () => {
    render(<Harness enabled />);

    fireEvent.keyDown(window, { key: 'a', repeat: true });

    expect(screen.getByTestId('letters')).toHaveTextContent('');
  });

  it('ignores modifier combos (ctrl/meta/alt)', () => {
    render(<Harness enabled />);

    fireEvent.keyDown(window, { key: 'a', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'a', metaKey: true });
    fireEvent.keyDown(window, { key: 'a', altKey: true });

    expect(screen.getByTestId('letters')).toHaveTextContent('');
  });

  it('ignores non-letter keys', () => {
    render(<Harness enabled />);

    fireEvent.keyDown(window, { key: '1' });
    fireEvent.keyDown(window, { key: 'Enter' });
    fireEvent.keyDown(window, { key: ' ' });

    expect(screen.getByTestId('letters')).toHaveTextContent('');
  });

  it('is inert when enabled is false', () => {
    render(<Harness enabled={false} />);

    fireEvent.keyDown(window, { key: 'a' });

    expect(screen.getByTestId('letters')).toHaveTextContent('');
  });
});
