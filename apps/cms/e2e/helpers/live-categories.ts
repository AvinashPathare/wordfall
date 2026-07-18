import type { Page } from '@playwright/test';

interface LiveCategoryRow {
  id: string;
  name: string;
  slug: string;
  emoji: string;
  color: string;
  sortOrder: number;
  enabled: boolean;
  locale: string;
}

/**
 * Reads the LIVE `categories` table straight out of the `/categories` page's
 * own DOM — a dev-login-only `<script id="e2e-live-categories">` JSON dump
 * of the exact rows `app/(cms)/categories/page.tsx` already fetched via
 * `getDefaultDb()` for that render (see that page's docstring). The core
 * E2E assertion for the patches-not-tables invariant: editing through the UI
 * must never change what this returns. Must be called with `page` already
 * on `/categories` (e.g. right after `loginAs`, which lands there).
 *
 * The page escapes `<` before embedding the JSON (`escapeForInlineScript` in
 * `page.tsx` — a category field containing a literal `</script>` could
 * otherwise break out of the tag); plain `JSON.parse` here round-trips that
 * escape back to `<` unchanged, so this reader needs no matching unescape
 * step of its own.
 */
export async function readLiveCategories(page: Page): Promise<LiveCategoryRow[]> {
  const raw = await page.locator('#e2e-live-categories').textContent();
  if (raw === null) {
    throw new Error('readLiveCategories: #e2e-live-categories script tag not found on the page.');
  }
  return JSON.parse(raw) as LiveCategoryRow[];
}
