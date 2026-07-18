import { expect, test } from '@playwright/test';
import { loginAs } from './helpers/login';

/**
 * E1's mandated E2E scenarios (plan Task E1 step 5): unauthenticated →
 * redirected to /login; editor via dev login reaches /categories; editor
 * hitting /admin/profiles → 403 page; admin reaches it. Each test uses its
 * own unique email so the four scenarios can never interfere with each
 * other's `profiles` row even though they share one DB/server for the whole
 * run (see `playwright.config.ts`'s determinism note).
 */
test.describe('auth shell', () => {
  test('unauthenticated visitor hitting a (cms) route is redirected to /login', async ({ page }) => {
    await page.goto('/categories');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('editor reaches /categories via dev login', async ({ page }) => {
    await loginAs(page, 'editor-categories@example.com', 'editor');

    await expect(page).toHaveURL(/\/categories$/);
    await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible();
  });

  test('editor hitting /admin/profiles sees a 403, not the profiles table', async ({ page }) => {
    await loginAs(page, 'editor-forbidden@example.com', 'editor');

    await page.goto('/admin/profiles');
    await expect(page.getByRole('heading', { name: /Forbidden/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Profiles' })).not.toBeVisible();
  });

  test('admin reaches /admin/profiles', async ({ page }) => {
    await loginAs(page, 'admin-profiles@example.com', 'admin');

    await page.goto('/admin/profiles');
    await expect(page.getByRole('heading', { name: 'Profiles' })).toBeVisible();
    // The admin's own dev-login upsert is visible in the list it just
    // rendered (scoped to the table cell — the header nav also shows this
    // same email, e.g. "admin-profiles@example.com · admin").
    await expect(page.getByRole('cell', { name: 'admin-profiles@example.com' })).toBeVisible();
  });
});
