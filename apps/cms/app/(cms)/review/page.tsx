import Link from 'next/link';
import { desc, eq } from 'drizzle-orm';
import { changesetItems, changesets } from '../../../drizzle/schema';
import { getDefaultDb } from '../../../src/server/default-db';
import { HttpError, requireRole } from '../../../src/server/guards';
import { getSession } from '../../../src/server/session';

/**
 * E6: the publisher queue — every `in_review` changeset, author + item
 * count, linking into `/review/[id]`'s field-level diff (plan Task E6:
 * "publisher queue: in_review changesets w/ author + counts"). Gated the
 * same way `admin/profiles/page.tsx` gates `/admin/*` (in-page 403, not a
 * redirect — `requireRole` re-checked here is advisory for the page render
 * only; the REAL enforcement for every mutation this queue links to lives in
 * `src/server/actions/review.ts`, re-checked independently on every call).
 */
export default async function ReviewQueuePage() {
  const session = await getSession();

  try {
    requireRole(session, 'publisher');
  } catch (error) {
    if (error instanceof HttpError) {
      return (
        <div className="wf-card">
          <h1>{error.status} — Forbidden</h1>
          <p>{error.message}</p>
        </div>
      );
    }
    throw error;
  }

  const db = getDefaultDb();
  const rows = await db
    .select()
    .from(changesets)
    .where(eq(changesets.status, 'in_review'))
    .orderBy(desc(changesets.id));

  const counts = await Promise.all(
    rows.map((row) =>
      db
        .select({ id: changesetItems.id })
        .from(changesetItems)
        .where(eq(changesetItems.changesetId, row.id))
        .then((items) => items.length),
    ),
  );

  return (
    <div className="wf-review-queue-page">
      <h1>Review queue</h1>

      {rows.length === 0 ? <p className="wf-empty">Nothing waiting for review.</p> : null}

      <ul className="wf-review-queue">
        {rows.map((row, index) => (
          <li key={row.id} className="wf-card wf-review-queue-item" data-changeset-id={row.id}>
            <Link href={`/review/${row.id}`}>
              Changeset #{row.id} — {row.author}
            </Link>
            <span className="wf-review-queue-count">
              {counts[index]} change{counts[index] === 1 ? '' : 's'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
