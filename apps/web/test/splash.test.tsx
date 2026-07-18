import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ServicesProvider } from '../src/app/services';
import { Splash } from '../src/screens/Splash';
import { buildStubServices } from './fixtures';

// Splash's returning-player check goes through `hasCompletedRound()` — mocked
// here so each test controls it directly, rather than needing a real (or
// fake-indexeddb) IdbKeyValue just to flip one boolean.
vi.mock('../src/lib/returning', () => ({
  hasCompletedRound: vi.fn(),
  markRoundCompleted: vi.fn(),
}));

import { hasCompletedRound } from '../src/lib/returning';

const mockedHasCompletedRound = vi.mocked(hasCompletedRound);

function renderSplash() {
  const router = createMemoryRouter(
    [
      { path: '/', element: <Splash /> },
      { path: '/categories', element: <div data-testid="categories-screen">Categories</div> },
    ],
    { initialEntries: ['/'] }
  );

  const utils = render(
    <ServicesProvider services={buildStubServices()}>
      <RouterProvider router={router} />
    </ServicesProvider>
  );

  return { router, ...utils };
}

describe('Splash', () => {
  beforeEach(() => {
    mockedHasCompletedRound.mockReset();
  });

  it('first-time player: renders brand + Play button, and clicking Play navigates to /categories', async () => {
    mockedHasCompletedRound.mockResolvedValue(false);
    const user = userEvent.setup();

    renderSplash();

    expect(await screen.findByRole('heading', { name: /wordfall/i })).toBeInTheDocument();
    const playButton = screen.getByRole('button', { name: /play/i });

    await user.click(playButton);

    expect(await screen.findByTestId('categories-screen')).toBeInTheDocument();
  });

  it('returning player: hasCompletedRound() resolving true pushes to /categories, so back returns to Splash (F-SPL-03)', async () => {
    mockedHasCompletedRound.mockResolvedValue(true);

    const { router } = renderSplash();

    await waitFor(() => expect(router.state.location.pathname).toBe('/categories'));
    // A PUSH (not a REPLACE) navigation is what grows history length —
    // confirmed directly by navigating back and landing on Splash again.
    expect(router.state.historyAction).toBe('PUSH');

    await router.navigate(-1);

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('is axe-clean', async () => {
    mockedHasCompletedRound.mockResolvedValue(false);

    const { container } = renderSplash();
    await screen.findByRole('button', { name: /play/i });

    const results = await axe.run(container);

    expect(results.violations).toEqual([]);
  });
});
