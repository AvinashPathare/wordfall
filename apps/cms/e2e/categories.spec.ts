import { expect, test } from '@playwright/test';
import { loginAs } from './helpers/login';
import { readLiveCategories } from './helpers/live-categories';

/**
 * E2's mandated scenario (plan Task E2 step 5): an editor creates a category
 * through the UI, it appears with a "draft" badge, and — the core
 * patches-not-tables invariant — the LIVE `categories` table is provably
 * unchanged (`readLiveCategories`, a debug route reading straight from the
 * test server's DB — see that route's docstring for why not a second direct
 * DB connection). A few more scenarios beyond the bare minimum cover the
 * rest of E2's UI surface (contrast gate, edit, delete, toggle) using the
 * same real dev-login → categories flow. Deliberately does NOT drive an
 * actual pointer drag-and-drop gesture — `reorderCategories` itself is
 * covered at the unit level (`test/category-actions.test.ts`), and
 * pointer-based DnD simulation is a well-known source of E2E flakiness this
 * suite's "run twice, zero flake" bar doesn't need to take on.
 */
test.describe('category editor', () => {
  test('editor creates a category via the UI: it appears with a draft badge, and the live categories table is unchanged', async ({
    page,
  }) => {
    await loginAs(page, 'editor-categories-create@example.com', 'editor');

    const before = await readLiveCategories(page);

    await page.getByRole('button', { name: 'New category' }).click();
    const form = page.getByRole('form', { name: 'New category' });
    await form.getByLabel('Name').fill('Mythical Creatures');
    await form.getByRole('option', { name: '🦄' }).click();
    await form.getByLabel('Color').fill('#A78BFA');
    await form.getByRole('button', { name: 'Add category' }).click();

    const row = page.locator('[data-category-id="mythical-creatures"]');
    await expect(row).toBeVisible();
    await expect(row.getByText('Mythical Creatures')).toBeVisible();
    await expect(row.getByText(/draft/i)).toBeVisible();

    const after = await readLiveCategories(page);
    expect(after).toEqual(before);
    expect(after).toHaveLength(0);
  });

  test('a contrast-failing color blocks save; a passing color unblocks it', async ({ page }) => {
    await loginAs(page, 'editor-categories-contrast@example.com', 'editor');

    await page.getByRole('button', { name: 'New category' }).click();
    const form = page.getByRole('form', { name: 'New category' });
    await form.getByLabel('Name').fill('Low Contrast');
    await form.getByRole('option', { name: '🎨' }).click();

    const submit = form.getByRole('button', { name: 'Add category' });
    const colorField = form.getByLabel('Color');

    // Pinned failing case (contrast ratio ~1.38 against Night).
    await colorField.fill('#3B2B4E');
    await expect(form.getByText(/needs at least 4.5:1/i)).toBeVisible();
    await expect(submit).toBeDisabled();

    // Pinned passing case (contrast ratio ~6.49 against Night).
    await colorField.fill('#A78BFA');
    await expect(form.getByText(/passes WCAG AA/i)).toBeVisible();
    await expect(submit).toBeEnabled();

    await submit.click();
    await expect(page.locator('[data-category-id="low-contrast"]')).toBeVisible();

    // The live table is still untouched by this draft-only save.
    expect(await readLiveCategories(page)).toHaveLength(0);
  });

  test('editing a just-created category updates it in place and keeps the draft badge', async ({ page }) => {
    await loginAs(page, 'editor-categories-edit@example.com', 'editor');

    await page.getByRole('button', { name: 'New category' }).click();
    const createForm = page.getByRole('form', { name: 'New category' });
    await createForm.getByLabel('Name').fill('Space Stuff');
    await createForm.getByRole('option', { name: '🚀' }).click();
    await createForm.getByLabel('Color').fill('#A78BFA');
    await createForm.getByRole('button', { name: 'Add category' }).click();

    const row = page.locator('[data-category-id="space-stuff"]');
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: 'Edit' }).click();
    const editForm = page.getByRole('form', { name: 'Edit category' });
    await editForm.getByLabel('Name').fill('Outer Space');
    await editForm.getByRole('button', { name: 'Save changes' }).click();

    await expect(row.getByText('Outer Space')).toBeVisible();
    await expect(row.getByText(/draft/i)).toBeVisible();
    expect(await readLiveCategories(page)).toHaveLength(0);
  });

  test('toggling enabled shows a Disabled badge; deleting removes the row', async ({ page }) => {
    await loginAs(page, 'editor-categories-toggle@example.com', 'editor');

    await page.getByRole('button', { name: 'New category' }).click();
    const form = page.getByRole('form', { name: 'New category' });
    await form.getByLabel('Name').fill('Toggle Me');
    await form.getByRole('option', { name: '🎯' }).click();
    await form.getByLabel('Color').fill('#A78BFA');
    await form.getByRole('button', { name: 'Add category' }).click();

    const row = page.locator('[data-category-id="toggle-me"]');
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: 'Disable' }).click();
    await expect(row.getByText('Disabled')).toBeVisible();

    await row.getByRole('button', { name: 'Delete' }).click();
    await expect(row).toHaveCount(0);
    expect(await readLiveCategories(page)).toHaveLength(0);
  });
});
