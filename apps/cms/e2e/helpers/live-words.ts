import type { Page } from '@playwright/test';

interface LiveWordRow {
  id: string;
  categoryId: string;
  text: string;
  hint: string;
  difficulty: 'easy' | 'medium' | 'hard';
  enabled: boolean;
}

/**
 * Reads the LIVE `words` table (filtered to the category the current
 * `/categories/[id]/words` page is showing) straight out of that page's own
 * DOM — the same `#e2e-live-*` dev-login-only dump pattern
 * `e2e/helpers/live-categories.ts` uses for `#e2e-live-categories` (see that
 * file's docstring for the full rationale); this reads
 * `app/(cms)/categories/[id]/words/page.tsx`'s `#e2e-live-words` script tag
 * instead. Must be called with `page` already on a `/categories/[id]/words`
 * page.
 */
export async function readLiveWords(page: Page): Promise<LiveWordRow[]> {
  const raw = await page.locator('#e2e-live-words').textContent();
  if (raw === null) {
    throw new Error('readLiveWords: #e2e-live-words script tag not found on the page.');
  }
  return JSON.parse(raw) as LiveWordRow[];
}
