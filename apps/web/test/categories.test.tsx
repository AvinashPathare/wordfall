import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Category, ContentRepository, ContentSnapshot, SyncResult } from '@wordfall/content-client';
import {
  KeyValueRecentWordsStore,
  KeyValueSettingsStore,
  KeyValueStatsStore,
  MemoryKeyValue,
  SeedContentRepository,
} from '@wordfall/content-client';
import { ServicesProvider, type Services } from '../src/app/services';
import { Categories } from '../src/screens/Categories';
import { FakeAnalytics } from './fixtures';

// Synthetic fixture data (no dictionary words, no real seed category
// names/colors, matching packages/game-hooks/test/fixtures.ts's convention)
// — the "animals" id below is only ever used as a URL slug in these tests,
// never as display copy, so it never collides with apps/web's
// no-content-literals lint rule (which only scans src/**, not test/**
// anyway).
function buildSnapshot(overrides?: Partial<ContentSnapshot>): ContentSnapshot {
  return {
    schemaVersion: '1.0',
    contentVersion: 3,
    publishedAt: '2026-07-01T00:00:00Z',
    config: { maxWrong: 6 },
    categories: [
      { id: 'animals', name: 'Critter Set', emoji: '🐾', color: '#224466', order: 1, enabled: true, locale: 'en' },
      { id: 'orbit', name: 'Orbit Set', emoji: '🪐', color: '#663322', order: 2, enabled: true, locale: 'en' },
    ],
    words: [
      { id: 'w-a-1', categoryId: 'animals', text: 'FOX', hint: 'clue-fox', difficulty: 'easy', enabled: true },
      { id: 'w-o-1', categoryId: 'orbit', text: 'MOON', hint: 'clue-moon', difficulty: 'easy', enabled: true },
    ],
    ...overrides,
  };
}

function buildServices(repo: ContentRepository): Services {
  const keyValue = new MemoryKeyValue();
  return {
    repo,
    recent: new KeyValueRecentWordsStore(keyValue),
    stats: new KeyValueStatsStore(keyValue),
    settings: new KeyValueSettingsStore(keyValue),
    analytics: new FakeAnalytics(),
  };
}

function renderCategories(repo: ContentRepository) {
  const router = createMemoryRouter(
    [
      { path: '/categories', element: <Categories /> },
      { path: '/play/:categoryId', element: <div data-testid="play-screen" /> },
      { path: '/settings', element: <div data-testid="settings-screen" /> },
    ],
    { initialEntries: ['/categories'] }
  );

  const utils = render(
    <ServicesProvider services={buildServices(repo)}>
      <RouterProvider router={router} />
    </ServicesProvider>
  );

  return { router, ...utils };
}

/** A repo whose reads never resolve — keeps `useCategories` pinned in `loading` for the life of the test. */
function buildPendingRepo(): ContentRepository {
  return {
    getSnapshot: () => new Promise<ContentSnapshot>(() => {}),
    getCategories: () => new Promise<Category[]>(() => {}),
    getWords: () => Promise.resolve([]),
    sync: () => new Promise<SyncResult>(() => {}),
  };
}

/**
 * Fails the first `getCategories()` read (→ `useCategories` state 'error'),
 * then succeeds on every subsequent read. Tracks `sync()` calls so the retry
 * test can assert the hook's real `retry()` semantics (C6: re-sync before
 * re-read — see packages/game-hooks/src/use-categories.ts).
 */
function buildFailFirstRepo(snapshot: ContentSnapshot): ContentRepository & { syncCalls: number } {
  let reads = 0;
  const repo = {
    syncCalls: 0,
    async getSnapshot() {
      return snapshot;
    },
    async getCategories() {
      reads += 1;
      if (reads === 1) {
        throw new Error('simulated read failure');
      }
      return snapshot.categories;
    },
    async getWords() {
      return [];
    },
    async sync(): Promise<SyncResult> {
      repo.syncCalls += 1;
      return { result: 'not-modified', latencyMs: 1 };
    },
  };
  return repo;
}

describe('Categories', () => {
  it('loading: renders 6 SkeletonTiles with aria-busy on the grid, and is axe-clean', async () => {
    const { container } = renderCategories(buildPendingRepo());

    const grid = screen.getByTestId('categories-grid');
    expect(grid).toHaveAttribute('aria-busy', 'true');
    expect(within(grid).getAllByTestId('skeleton-tile')).toHaveLength(6);

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it("error: renders ErrorState with a Retry button; clicking it re-invokes the hook's retry() (repo.sync() re-called), then shows tiles; axe-clean before and after", async () => {
    const repo = buildFailFirstRepo(buildSnapshot());
    const user = userEvent.setup();

    const { container } = renderCategories(repo);

    await screen.findByRole('button', { name: /retry/i });
    expect(repo.syncCalls).toBe(0);

    let results = await axe.run(container);
    expect(results.violations).toEqual([]);

    await user.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => expect(screen.getByTestId('categories-grid')).toBeInTheDocument());
    expect(repo.syncCalls).toBe(1);
    expect(within(screen.getByTestId('categories-grid')).getAllByRole('button')).toHaveLength(2);

    results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it('empty: renders EmptyState friendly copy and is axe-clean', async () => {
    const repo = new SeedContentRepository(buildSnapshot({ categories: [], words: [] }));

    const { container } = renderCategories(repo);

    await screen.findByText(/no categories/i);
    expect(screen.queryByTestId('categories-grid')).not.toBeInTheDocument();

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it('ready: renders one tile per category with --category inline style; clicking a tile navigates to /play/:categoryId; axe-clean', async () => {
    const repo = new SeedContentRepository(buildSnapshot());
    const user = userEvent.setup();

    const { container, router } = renderCategories(repo);

    // `categories-grid` exists in both the loading and ready states (it's
    // the shared grid container), so wait for it to actually contain tiles
    // rather than resolving as soon as the loading skeleton grid mounts.
    await waitFor(() => expect(within(screen.getByTestId('categories-grid')).getAllByRole('button')).toHaveLength(2));

    const animalsTile = screen.getByRole('button', { name: /critter set/i });
    expect(animalsTile.style.getPropertyValue('--category')).toBe('#224466');

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);

    await user.click(animalsTile);

    await waitFor(() => expect(router.state.location.pathname).toBe('/play/animals'));
  });

  it('header: a Settings entry point (gear) navigates to /settings (G6/M3-4)', async () => {
    const repo = new SeedContentRepository(buildSnapshot());
    const user = userEvent.setup();

    const { router } = renderCategories(repo);
    await waitFor(() => expect(within(screen.getByTestId('categories-grid')).getAllByRole('button')).toHaveLength(2));

    await user.click(screen.getByRole('link', { name: 'Settings' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/settings'));
  });
});
