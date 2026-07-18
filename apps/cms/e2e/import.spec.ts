import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { loginAs } from './helpers/login';
import { readLiveWords } from './helpers/live-words';

/**
 * E4's mandated scenario (plan Task E4 step): an editor pastes the
 * `words-with-2-bad-rows.csv` fixture, the report lists exactly rows 3 & 7
 * with reasons, and nothing imports (the LIVE `words` table is provably
 * unchanged throughout, same `#e2e-live-words` dump pattern
 * `e2e/words.spec.ts` uses — see that file's docstring); a clean paste
 * imports every row, they appear on the words screen with "New · Draft"
 * badges, and the live table is STILL untouched (patches-not-tables holds
 * for a bulk import exactly like a single-word create).
 *
 * Categories have no seed data in this harness, so each test creates its
 * own category through the UI first (mirroring `e2e/words.spec.ts`'s own
 * pattern), reaches the import screen via the "Import CSV" toolbar link on
 * the words screen (proving that link is actually wired, not just present
 * in isolation), and reads the two CSV fixtures straight off disk — the
 * exact same files `test/csv-import.test.ts`/`test/import-actions.test.ts`
 * unit-test against, so this suite is provably exercising the same fixture
 * content, not a hand-retyped copy that could drift.
 */
const fixturesDir = new URL('../test/fixtures/', import.meta.url);

function loadFixture(name: string): string {
  return readFileSync(new URL(name, fixturesDir), 'utf8');
}

const badFixtureCsv = loadFixture('words-with-2-bad-rows.csv');
const cleanFixtureCsv = loadFixture('words-clean.csv');

async function createCategoryAndOpenImport(page: Page, name: string, id: string): Promise<void> {
  await page.getByRole('button', { name: 'New category' }).click();
  const form = page.getByRole('form', { name: 'New category' });
  await form.getByLabel('Name').fill(name);
  await form.getByRole('option', { name: '🦄' }).click();
  await form.getByLabel('Color').fill('#A78BFA');
  await form.getByRole('button', { name: 'Add category' }).click();
  await expect(page.locator(`[data-category-id="${id}"]`)).toBeVisible();

  await page.getByRole('link', { name: 'Words' }).click();
  await page.waitForURL(`**/categories/${id}/words`);
  await page.getByRole('link', { name: 'Import CSV' }).click();
  await page.waitForURL(`**/categories/${id}/import`);
}

test.describe('bulk CSV import', () => {
  test('the bad fixture reports exactly rows 3 & 7 with reasons; nothing imports; the live words table stays empty throughout', async ({
    page,
  }) => {
    await loginAs(page, 'editor-import-bad@example.com', 'editor');
    await createCategoryAndOpenImport(page, 'Import Bad', 'import-bad');

    const importForm = page.getByRole('form', { name: 'Import words CSV' });
    await importForm.getByLabel('CSV text').fill(badFixtureCsv);
    await importForm.getByRole('button', { name: 'Import' }).click();

    await expect(page.getByText(/2 rows failed validation — nothing was imported/i)).toBeVisible();
    const errorRows = page.locator('[data-import-error-row]');
    await expect(errorRows).toHaveCount(2);
    await expect(page.locator('[data-import-error-row="3"]')).toBeVisible();
    await expect(page.locator('[data-import-error-row="3"]')).toContainText(/whitespace/i);
    await expect(page.locator('[data-import-error-row="7"]')).toBeVisible();

    // Nothing imported: back on the words screen, no rows appeared, and the
    // live `words` table (dumped by that page, dev-login-only) is untouched.
    await page.goto('/categories/import-bad/words');
    await expect(page.locator('[data-word-id]')).toHaveCount(0);
    expect(await readLiveWords(page)).toHaveLength(0);
  });

  test('a clean CSV imports every row with draft badges; the live words table stays untouched', async ({ page }) => {
    await loginAs(page, 'editor-import-clean@example.com', 'editor');
    await createCategoryAndOpenImport(page, 'Import Clean', 'import-clean');

    const before = await (async () => {
      await page.goto('/categories/import-clean/words');
      const rows = await readLiveWords(page);
      await page.goto('/categories/import-clean/import');
      return rows;
    })();
    expect(before).toHaveLength(0);

    const importForm = page.getByRole('form', { name: 'Import words CSV' });
    await importForm.getByLabel('CSV text').fill(cleanFixtureCsv);
    await importForm.getByRole('button', { name: 'Import' }).click();

    await expect(page.getByText('Imported 5 words.')).toBeVisible();
    await page.getByRole('link', { name: 'View words' }).click();
    await page.waitForURL('**/categories/import-clean/words');

    await expect(page.locator('[data-word-id]')).toHaveCount(5);
    await expect(page.getByText('New · Draft').first()).toBeVisible();
    await expect(page.locator('[data-word-id="import-clean-sierra-mike"]')).toBeVisible();

    const after = await readLiveWords(page);
    expect(after).toEqual(before);
    expect(after).toHaveLength(0);
  });
});
