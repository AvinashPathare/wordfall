import { expect, test } from '@playwright/test';
import { loginAs } from './helpers/login';

/**
 * E6's mandated scenario — the M2-gate rehearsal (plan Task E6 E2E): an
 * editor creates a category (valid contrast color) and imports 20 synthetic
 * words via the CSV paste flow (reusing E4's import screen), submits the
 * resulting draft for review, a publisher opens the review queue, sees the
 * field-level diff (20 word adds + 1 category add, zero blocking findings),
 * publishes, then this same test fetches `GET /v1/content` from the SAME
 * dev server (`page.request`, not a second DB connection) and asserts the
 * published payload actually contains the category and its 20 words, and
 * that the ETag's embedded version and the response body's `contentVersion`
 * agree (the same "canary-style" consistency `test/canary-routes.test.ts`
 * checks at the unit level). Finally, a second publish attempt on the very
 * same (now-published) changeset is made from the still-open review screen —
 * the draft→in_review→published status flow's 409 case — and asserted
 * visible in the UI, not just at the action layer.
 *
 * The 20-word CSV is built inline from a synthetic word list (never a file
 * on disk) — this suite doesn't reuse `test/fixtures/*.csv` (those are E4's
 * validation-error fixtures, not a "happy path, many words" one).
 */

const CATEGORY_NAME = 'Publish Flow';
const CATEGORY_ID = 'publish-flow';
const EDITOR_EMAIL = 'editor-publish-flow@example.com';
const PUBLISHER_EMAIL = 'publisher-publish-flow@example.com';

const SYNTHETIC_WORDS = [
  'Alpha',
  'Bravo',
  'Charlie',
  'Delta',
  'Echo',
  'Foxtrot',
  'Golf',
  'Hotel',
  'India',
  'Juliett',
  'Kilo',
  'Lima',
  'Mike',
  'November',
  'Oscar',
  'Papa',
  'Quebec',
  'Romeo',
  'Sierra',
  'Tango',
];

function buildSyntheticWordsCsv(): string {
  const header = 'text,hint,difficulty';
  const rows = SYNTHETIC_WORDS.map((word) => `${word},Synthetic E2E hint for ${word},`);
  return [header, ...rows].join('\n');
}

test.describe('draft → review → publish flow (M2 rehearsal)', () => {
  test('editor creates a category + 20 words, submits for review; a publisher reviews the diff and publishes; /v1/content serves it; a second publish attempt 409s in the UI', async ({
    page,
  }) => {
    // --- Editor: create the category (valid contrast color) ---
    await loginAs(page, EDITOR_EMAIL, 'editor');

    await page.getByRole('button', { name: 'New category' }).click();
    const categoryForm = page.getByRole('form', { name: 'New category' });
    await categoryForm.getByLabel('Name').fill(CATEGORY_NAME);
    await categoryForm.getByRole('option', { name: '🦄' }).click();
    await categoryForm.getByLabel('Color').fill('#A78BFA');
    await categoryForm.getByRole('button', { name: 'Add category' }).click();
    await expect(page.locator(`[data-category-id="${CATEGORY_ID}"]`)).toBeVisible();

    // --- Editor: import 20 synthetic words via the CSV paste flow (E4) ---
    await page.getByRole('link', { name: 'Words' }).click();
    await page.waitForURL(`**/categories/${CATEGORY_ID}/words`);
    await page.getByRole('link', { name: 'Import CSV' }).click();
    await page.waitForURL(`**/categories/${CATEGORY_ID}/import`);

    const importForm = page.getByRole('form', { name: 'Import words CSV' });
    await importForm.getByLabel('CSV text').fill(buildSyntheticWordsCsv());
    await importForm.getByRole('button', { name: 'Import' }).click();
    await expect(page.getByText(`Imported ${SYNTHETIC_WORDS.length} words.`)).toBeVisible();

    // --- Editor: submit the draft for review ---
    await page.goto('/categories');
    await expect(page.locator(`[data-category-id="${CATEGORY_ID}"]`)).toBeVisible();
    await page.getByRole('button', { name: 'Submit for review' }).click();
    // The button only ever renders for an open DRAFT (findOpenDraftFor
    // returns null once submitted) — its disappearance is itself proof the
    // status transition landed.
    await expect(page.locator('.wf-submit-review')).toHaveCount(0);

    // --- Sign out the editor: an authenticated session at /login redirects
    // straight past the dev-login form (app/login/page.tsx), so switching
    // roles in the same browser context needs a real sign-out first, not
    // just another loginAs() call.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/login');

    // --- Publisher: open the review queue, find this changeset ---
    await loginAs(page, PUBLISHER_EMAIL, 'publisher');
    await page.goto('/review');

    const queueItem = page.locator('.wf-review-queue-item').filter({ hasText: EDITOR_EMAIL });
    await expect(queueItem).toHaveCount(1);
    await queueItem.getByRole('link').click();
    await page.waitForURL(/\/review\/\d+$/);

    // --- Publisher: the field-level diff shows the 20 word adds + 1 category add, zero blockers ---
    const newWordDiffs = page.locator('[data-diff-kind="new"][data-diff-entity="word"]');
    await expect(newWordDiffs).toHaveCount(SYNTHETIC_WORDS.length);
    const newCategoryDiffs = page.locator('[data-diff-kind="new"][data-diff-entity="category"]');
    await expect(newCategoryDiffs).toHaveCount(1);
    await expect(page.locator('[data-finding-severity="block"]')).toHaveCount(0);

    // --- Publisher: publish ---
    await page.getByRole('button', { name: 'Publish' }).click();
    const successPanel = page.locator('[data-publish-result="success"]');
    await expect(successPanel).toBeVisible();
    const successText = (await successPanel.textContent()) ?? '';
    const uiVersionMatch = successText.match(/content version (\d+)/);
    expect(uiVersionMatch).not.toBeNull();
    const uiContentVersion = Number(uiVersionMatch![1]);

    // --- Fetch GET /v1/content from the SAME dev server (page.request, not a second DB connection) ---
    const contentResponse = await page.request.get('/v1/content');
    expect(contentResponse.status()).toBe(200);

    const etag = contentResponse.headers()['etag'];
    expect(etag).toMatch(/^"v\d+-[0-9a-f]{8}"$/);
    const etagVersionMatch = etag!.match(/^"v(\d+)-[0-9a-f]{8}"$/);
    const etagContentVersion = Number(etagVersionMatch![1]);

    const body = (await contentResponse.json()) as {
      contentVersion: number;
      categories: Array<{ id: string; name: string }>;
      words: Array<{ id: string; categoryId: string; text: string }>;
    };

    // Canary-style consistency: the body's own contentVersion, the ETag's
    // embedded version, and what the UI just reported all agree.
    expect(body.contentVersion).toBe(etagContentVersion);
    expect(body.contentVersion).toBe(uiContentVersion);

    const publishedCategory = body.categories.find((category) => category.id === CATEGORY_ID);
    expect(publishedCategory).toBeDefined();
    expect(publishedCategory?.name).toBe(CATEGORY_NAME);

    const publishedWords = body.words.filter((word) => word.categoryId === CATEGORY_ID);
    expect(publishedWords).toHaveLength(SYNTHETIC_WORDS.length);
    expect(publishedWords.map((word) => word.text).sort()).toEqual([...SYNTHETIC_WORDS].sort());

    // --- A second publish attempt on the same (now-published) changeset: 409, surfaced in the UI ---
    await page.getByRole('button', { name: 'Publish' }).click();
    const errorPanel = page.locator('[data-publish-result="error"]');
    await expect(errorPanel).toBeVisible();
    await expect(errorPanel).toHaveAttribute('data-publish-http-status', '409');

    // The first publish's result is still what actually happened — a second,
    // rejected attempt must never have inserted another publishes row.
    const contentResponseAfterSecondAttempt = await page.request.get('/v1/content', {
      headers: { 'If-None-Match': etag! },
    });
    expect(contentResponseAfterSecondAttempt.status()).toBe(304);
  });
});
