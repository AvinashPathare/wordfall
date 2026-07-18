import { expect, test, type Page } from '@playwright/test';

/**
 * G5's M2-gate airplane-mode rehearsal: install the precache while online,
 * go fully offline, then play a complete win AND a complete lose round from
 * the built app (`VITE_E2E=1 vite build`, served by `vite preview` — see
 * `playwright.config.ts`). Every assertion below runs against the real
 * production service worker; there is no mocking of `fetch` or the network
 * layer beyond Playwright's own `context.setOffline`.
 *
 * `/v1/content` is never precached and has no runtime-caching entry (G5
 * brief step 1 — the IndexedDB seed/sync layer owns content, not the SW), so
 * it is unreachable both online (there is no real content service behind
 * `vite preview`) and offline. `useContentSync` swallows that failure
 * silently (F-SYNC-03) and the app plays entirely from the bundled seed
 * (`packages/content-client/seed/seed.json` — Animals/Food/Space, 10 words
 * each, `maxWrong: 6`) — this spec proves that by playing a full round with
 * zero error UI on screen at any point.
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const LOSE_GUESS_COUNT = 6; // seed.json config.maxWrong

/** Resolves once the SW registered for this page has actually activated (not merely installing) — `ready` only ever resolves once `registration.active` is set, so checking it is a belt-and-braces confirmation, not a redundant wait. */
async function waitForServiceWorkerActive(page: Page): Promise<void> {
  const active = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) {
      return false;
    }
    const registration = await navigator.serviceWorker.ready;
    return Boolean(registration.active);
  });
  expect(active).toBe(true);
}

/** The play screen's e2e-only answer seam (`Play.tsx`, `VITE_E2E === '1'`) — normalized uppercase, no punctuation in this seed pack. */
async function readAnswer(page: Page): Promise<string> {
  const playScreen = page.getByTestId('play-screen');
  await expect(playScreen).toHaveAttribute('data-answer', /^[A-Z]+$/);
  return (await playScreen.getAttribute('data-answer')) ?? '';
}

function distinctLetters(answer: string): string[] {
  return Array.from(new Set(answer.split('')));
}

/** Clicks one on-screen keyboard key by letter (`KeyCap`'s a11y label is `Letter X — <state>`). */
async function guessLetter(page: Page, letter: string): Promise<void> {
  await page.locator(`button[aria-label^="Letter ${letter} —"]`).click();
}

async function assertNoErrorUi(page: Page): Promise<void> {
  await expect(page.getByRole('alert')).toHaveCount(0);
}

test.describe('offline round (airplane mode)', () => {
  test('precaches online, then plays a full win and a full lose round fully offline with zero error UI', async ({
    page,
    context,
  }) => {
    // 1. Visit online once — the SW installs and precaches the app shell.
    await page.goto('/');
    await waitForServiceWorkerActive(page);
    await assertNoErrorUi(page);

    // 2. Go offline, then reload — the shell must load entirely from the SW
    // precache (navigateFallback: 'index.html'), never from the network.
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Wordfall' })).toBeVisible();
    await assertNoErrorUi(page);

    // 3. Categories -> Animals, all client-side routing, no network needed.
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible();
    await assertNoErrorUi(page);
    await page.getByRole('button', { name: 'Animals' }).click();
    await expect(page.getByTestId('play-screen')).toBeVisible();

    // 4. Win: guess every distinct letter of the answer.
    const winAnswer = await readAnswer(page);
    for (const letter of distinctLetters(winAnswer)) {
      await guessLetter(page, letter);
    }
    const wonDialog = page.getByRole('dialog');
    await expect(wonDialog.getByRole('heading', { name: 'You won!' })).toBeVisible();
    await expect(wonDialog).toContainText(winAnswer);
    await assertNoErrorUi(page);

    // 5. Play again -> lose: guess LOSE_GUESS_COUNT distinct letters absent
    // from the new answer (maxWrong is 6 for every seed word). Wait for the
    // won dialog to actually unmount first — Play.tsx only lowers
    // `overlayVisible` in the same effect tick that a fresh `playing` round
    // lands, so this is the reliable signal that `data-answer` has already
    // been updated to the NEW round's word; reading it right after the
    // click (without this wait) can still observe the just-won round's
    // stale answer for one render.
    await wonDialog.getByRole('button', { name: 'Play again' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const loseAnswer = await readAnswer(page);
    const loseAnswerLetters = new Set(distinctLetters(loseAnswer));
    const losingGuesses = ALPHABET.filter((letter) => !loseAnswerLetters.has(letter)).slice(0, LOSE_GUESS_COUNT);
    expect(losingGuesses).toHaveLength(LOSE_GUESS_COUNT);
    for (const letter of losingGuesses) {
      await guessLetter(page, letter);
    }
    const lostDialog = page.getByRole('dialog');
    await expect(lostDialog.getByRole('heading', { name: 'Out of lives' })).toBeVisible();
    await expect(lostDialog).toContainText(loseAnswer);
    const missed = Array.from(loseAnswerLetters).sort().join(', ');
    await expect(lostDialog).toContainText(`Missed letters: ${missed}`);

    // 6. No error UI anywhere in this whole offline round, despite
    // /v1/content being unreachable throughout (F-SYNC-03).
    await assertNoErrorUi(page);
  });
});
