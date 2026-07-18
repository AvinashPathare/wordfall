import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { loginAs } from './helpers/login';
import { readLiveWords } from './helpers/live-words';

/**
 * E3's mandated scenario (plan Task E3 step): an editor adds an invalid
 * word (an inline `text` field error surfaced from the real `wordSchema`),
 * then a valid word (it appears with its suggested-difficulty), and — the
 * same patches-not-tables invariant `e2e/categories.spec.ts` proves for
 * categories — the LIVE `words` table is provably unchanged throughout
 * (`readLiveWords`).
 *
 * Categories have no seed data in this harness
 * (`e2e/helpers/db-server.ts` only runs migrations, no seed script), so
 * each test first creates its own category through the UI — mirroring
 * `e2e/categories.spec.ts`'s own pattern — before navigating to that
 * category's `/words` screen.
 */
async function createCategoryAndOpenWords(page: Page, name: string, id: string): Promise<void> {
  await page.getByRole('button', { name: 'New category' }).click();
  const form = page.getByRole('form', { name: 'New category' });
  await form.getByLabel('Name').fill(name);
  await form.getByRole('option', { name: '🦄' }).click();
  await form.getByLabel('Color').fill('#A78BFA');
  await form.getByRole('button', { name: 'Add category' }).click();
  await expect(page.locator(`[data-category-id="${id}"]`)).toBeVisible();

  await page.getByRole('link', { name: 'Words' }).click();
  await page.waitForURL(`**/categories/${id}/words`);
}

test.describe('word editor', () => {
  test('adding an invalid word shows an inline text field error; a valid word appears with its suggested difficulty; the live words table stays empty throughout', async ({
    page,
  }) => {
    await loginAs(page, 'editor-words-create@example.com', 'editor');
    await createCategoryAndOpenWords(page, 'Space Words', 'space-words');

    const before = await readLiveWords(page);
    expect(before).toHaveLength(0);

    const createForm = page.getByRole('form', { name: 'New word' });

    // Invalid: trailing whitespace ("A ") — a real wordSchema field error.
    await createForm.getByLabel('Text').fill('A ');
    await createForm.getByRole('button', { name: 'Add word' }).click();
    await expect(createForm.getByText(/whitespace/i)).toBeVisible();
    await expect(page.locator('[data-word-id]')).toHaveCount(0);

    // Valid, difficulty left on Auto: ELEPHANT (8 letters + 7 distinct = 15) -> medium.
    await createForm.getByLabel('Text').fill('ELEPHANT');
    await createForm.getByRole('button', { name: 'Add word' }).click();

    const row = page.locator('[data-word-id="space-words-elephant"]');
    await expect(row).toBeVisible();
    await expect(row.getByLabel('Difficulty')).toHaveValue('medium');

    const after = await readLiveWords(page);
    expect(after).toEqual(before);
    expect(after).toHaveLength(0);
  });

  test('an explicit difficulty override is respected even when it disagrees with the suggestion', async ({ page }) => {
    await loginAs(page, 'editor-words-override@example.com', 'editor');
    await createCategoryAndOpenWords(page, 'Short Words', 'short-words');

    const createForm = page.getByRole('form', { name: 'New word' });
    // CAT alone would suggest "easy" (n=6); explicitly override to "hard".
    await createForm.getByLabel('Text').fill('CAT');
    await createForm.getByLabel('Difficulty').selectOption('hard');
    await createForm.getByRole('button', { name: 'Add word' }).click();

    const row = page.locator('[data-word-id="short-words-cat"]');
    await expect(row).toBeVisible();
    await expect(row.getByLabel('Difficulty')).toHaveValue('hard');

    expect(await readLiveWords(page)).toHaveLength(0);
  });

  test('deleting a word removes it from the list while the live words table stays untouched', async ({ page }) => {
    await loginAs(page, 'editor-words-delete@example.com', 'editor');
    await createCategoryAndOpenWords(page, 'Ocean Life', 'ocean-life');

    const createForm = page.getByRole('form', { name: 'New word' });
    await createForm.getByLabel('Text').fill('WHALE');
    await createForm.getByRole('button', { name: 'Add word' }).click();

    const row = page.locator('[data-word-id="ocean-life-whale"]');
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: 'Delete' }).click();
    await expect(row).toHaveCount(0);

    expect(await readLiveWords(page)).toHaveLength(0);
  });
});
