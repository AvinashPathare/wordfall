import { redirect } from 'next/navigation';
import { categories as categoriesTable } from '../../../drizzle/schema';
import { submitForReviewAction } from '../../../src/server/actions/review-server-actions';
import { effectiveCategories, findOpenDraftFor, listPatches, sortCategoryRows } from '../../../src/server/changesets';
import { getDefaultDb } from '../../../src/server/default-db';
import { getSession } from '../../../src/server/session';
import { CategoriesBoard } from './categories-board';
import type { CategoryViewRow } from './types';

/**
 * The real category editor screen (plan Task E2). Every read here goes
 * through the changeset overlay (`effectiveCategories`) — this page never
 * queries `categories` for anything but classifying each effective row's
 * draft status and listing pending deletions, and it never WRITES
 * `categories` at all; every mutation is a `src/server/actions/categories.ts`
 * Server Action, each of which patches `changeset_items` exclusively (plan
 * Global Constraint: "Tables = last-published state ONLY").
 *
 * Deliberately reads the session's draft via `findOpenDraftFor` (a read),
 * not `openDraftFor` (which creates one) — merely VIEWING this page must
 * never write a `changesets` row. The first actual edit (`createCategory`
 * et al., all of which call `openDraftFor`) is what lazily opens the draft.
 *
 * The dev-login-only `<script>` at the bottom re-serves `liveRows` (already
 * fetched above) verbatim so `e2e/categories.spec.ts` can assert the
 * patches-not-tables invariant — the live `categories` table is untouched by
 * editing — by reading it straight out of the DOM. Deliberately NOT a
 * separate `/api/debug/...` route hitting `getDefaultDb()` a second time:
 * that reproducibly `ECONNRESET`s the E2E harness's single-connection
 * PGlite-socket DB server (confirmed while building this — a brand-new
 * Next.js route entry gets its own module graph, hence its own independent
 * `default-db.ts` singleton and thus a second live connection, even though
 * the source imports the very same module). Reusing THIS render's own
 * already-successful query sidesteps that risk entirely.
 */

/**
 * Escapes `<` in a JSON string being embedded via `dangerouslySetInnerHTML`
 * into a `<script type="application/json">` — without this, a category
 * `name`/`emoji`/`color` value containing a literal `</script>` (fields an
 * editor fully controls) could prematurely close the tag and inject
 * arbitrary markup into the page. `<` is the standard escape (used by
 * e.g. Next.js's own RSC payload serialization) — valid inside a JSON string
 * literal and inert as HTML, so `JSON.parse` on the reading side (see
 * `e2e/helpers/live-categories.ts`) round-trips it back to `<` unchanged.
 */
function escapeForInlineScript(json: string): string {
  return json.replace(/</g, '\\u003c');
}

export default async function CategoriesPage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const db = getDefaultDb();
  const [liveRows, changesetId] = await Promise.all([db.select().from(categoriesTable), findOpenDraftFor(db, session)]);

  const patches = changesetId ? await listPatches(db, changesetId) : [];
  const patchByEntityId = new Map(
    patches.filter((patch) => patch.entity === 'category').map((patch) => [patch.entityId, patch.patch]),
  );
  const liveIds = new Set(liveRows.map((row) => row.id));

  const effective = changesetId ? await effectiveCategories(db, changesetId) : sortCategoryRows(liveRows);
  const rows: CategoryViewRow[] = effective.map((category) => {
    const patch = patchByEntityId.get(category.id);
    const status: CategoryViewRow['status'] = patch ? (liveIds.has(category.id) ? 'edited' : 'new') : 'unchanged';
    return { ...category, status };
  });

  const pendingDeletions = liveRows.filter((row) => {
    const patch = patchByEntityId.get(row.id);
    return patch !== undefined && (patch as { deleted?: unknown }).deleted === true;
  });

  const devLoginActive = process.env.AUTH_DEV_LOGIN === '1' && process.env.NODE_ENV !== 'production';

  return (
    <>
      {changesetId !== null ? (
        // E6: only ever rendered for a DRAFT changeset — `findOpenDraftFor`
        // (unlike `openDraftFor`) only ever returns a `status: 'draft'`
        // changeset id (see its own docstring), so this button never appears
        // once the author has already submitted (in_review) or it has
        // published — both leave `findOpenDraftFor` returning `null` here.
        <form action={submitForReviewAction} className="wf-submit-review">
          <input type="hidden" name="changesetId" value={changesetId} />
          <button type="submit" className="wf-button-secondary">
            Submit for review
          </button>
        </form>
      ) : null}
      <CategoriesBoard categories={rows} pendingDeletions={pendingDeletions} />
      {devLoginActive ? (
        <script
          type="application/json"
          id="e2e-live-categories"
          dangerouslySetInnerHTML={{ __html: escapeForInlineScript(JSON.stringify(liveRows)) }}
        />
      ) : null}
    </>
  );
}
