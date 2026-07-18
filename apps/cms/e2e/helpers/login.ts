import type { Page } from '@playwright/test';

/**
 * Drives the dev login form (`app/login/page.tsx`, rendered only because
 * `playwright.config.ts`'s `webServer` sets `AUTH_DEV_LOGIN=1`) end-to-end
 * through the real browser — not a cookie/localStorage shortcut — so this
 * also exercises the real `signIn('credentials', ...)` → `authorize` →
 * profiles-upsert → redirect path every later E2E task reuses (plan Task E1
 * interfaces: "E2E harness contract for later tasks ... helper `loginAs(page,
 * email, role)`").
 */
export async function loginAs(page: Page, email: string, role: 'editor' | 'publisher' | 'admin'): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Role').selectOption(role);
  await page.getByRole('button', { name: 'Dev sign in' }).click();
  await page.waitForURL('**/categories');
}
