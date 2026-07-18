import { expect, test, type Page } from '@playwright/test';

/**
 * F-SPL-03: a player who has ever finished a round is a "returning player" —
 * `markRoundCompleted()` (called by `Play.tsx` once a round ends) persists a
 * flag in IndexedDB, and `Splash` (`src/screens/Splash.tsx`) reads it on
 * every mount to skip straight to `/categories`. Relaunching the app (a full
 * navigation to `/`, exactly what an installed PWA does — its manifest
 * `start_url` is the root) always re-mounts Splash first, so this is the
 * scenario that actually exercises the redirect: completing a round, then
 * relaunching at `/`, must land on `/categories` without ever showing the
 * Play button. Splash's redirect is a `navigate()` PUSH (never a
 * replace/redirect — see that screen's doc comment), specifically so the
 * browser back button still has a real `/` history entry to return to.
 *
 * That "still returns here" is a claim about history mechanics, not about
 * the rendered UI staying put: once `hasCompletedRound()` is true, going
 * back to `/` re-mounts Splash, which re-checks the (still-true) flag and
 * immediately pushes forward to `/categories` again — by design, a
 * returning player never gets stuck looking at the Play button. That
 * re-forward is a real async round trip (an IndexedDB read), but it's fast
 * enough that polling `page.url()` after `goBack()` resolves reliably
 * observes `/categories` again, not `/` — asserting the transient state
 * that way would be a genuine race. Instead this test registers a
 * `framenavigated` listener *before* calling `goBack()`: Playwright reports
 * every same-document navigation (including React Router's
 * `history.pushState`/`popstate`-driven ones) as a distinct event over CDP,
 * in order, regardless of how quickly they happen — so it deterministically
 * proves `/` really was in the navigated sequence (the "back" landed on a
 * real Splash history entry) without racing to catch it mid-render.
 */

/** The play screen's e2e-only answer seam (`Play.tsx`, `VITE_E2E === '1'`). */
async function readAnswer(page: Page): Promise<string> {
  const playScreen = page.getByTestId('play-screen');
  await expect(playScreen).toHaveAttribute('data-answer', /^[A-Z]+$/);
  return (await playScreen.getAttribute('data-answer')) ?? '';
}

function distinctLetters(answer: string): string[] {
  return Array.from(new Set(answer.split('')));
}

async function guessLetter(page: Page, letter: string): Promise<void> {
  await page.locator(`button[aria-label^="Letter ${letter} —"]`).click();
}

async function winCurrentRound(page: Page): Promise<void> {
  const answer = await readAnswer(page);
  for (const letter of distinctLetters(answer)) {
    await guessLetter(page, letter);
  }
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'You won!' })).toBeVisible();
}

test.describe('returning-player shell (F-SPL-03)', () => {
  test('completing a round marks the player as returning: relaunching lands on /categories, and back still reaches /', async ({
    page,
  }) => {
    const root = 'http://localhost:4273/';

    // First-ever visit: not a returning player yet, Splash stays put.
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Wordfall' })).toBeVisible();

    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page).toHaveURL(/\/categories$/);
    await page.getByRole('button', { name: 'Animals' }).click();
    await expect(page.getByTestId('play-screen')).toBeVisible();

    await winCurrentRound(page);

    // Relaunch the app (a fresh navigation to the PWA's start_url) — the
    // returning-player flag now routes Splash straight past itself.
    await page.goto('/');
    await expect(page).toHaveURL(/\/categories$/);
    await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible();

    // Browser back reaches the real `/` history entry Splash's push left
    // behind — recorded via `framenavigated` (see the doc comment above for
    // why this beats polling `page.url()` after the fact) even though
    // Splash's own returning-player check immediately forwards past it
    // again to `/categories`.
    const navigatedUrls: string[] = [];
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) {
        navigatedUrls.push(frame.url());
      }
    });
    await page.goBack();
    await expect(page).toHaveURL(/\/categories$/);
    expect(navigatedUrls).toContain(root);
  });
});
