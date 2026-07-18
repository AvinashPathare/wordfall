import { notFound, redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { categories as categoriesTable, changesets, words as wordsTable } from '../../../../drizzle/schema';
import { listPatches } from '../../../../src/server/changesets';
import { getDefaultDb } from '../../../../src/server/default-db';
import { diffChangeset } from '../../../../src/server/review-diff';
import { getSession } from '../../../../src/server/session';
import { validateChangeset } from '../../../../src/server/validate-changeset';
import { ReviewDetail } from './review-detail';

/**
 * E6: one changeset's field-level diff + findings + publish/return-to-draft
 * controls (plan Task E6: "per-entity field-level diff (patch vs live row:
 * new/changed/deleted; per-field old→new) + findings panel ... + publish
 * button"). Viewing is open to any authenticated session (the `(cms)` layout's
 * baseline session gate); action AVAILABILITY (not enforcement — that's
 * `src/server/actions/review.ts`, re-checked independently) is computed here
 * from the session's role/email and passed down as booleans.
 *
 * Findings are re-run FRESH via `validateChangeset` on every render of this
 * page — deliberately, not read off any prior mutation's cached result:
 * `reorderCategoriesAction` (E2 review) discards the `validateChangeset`
 * result its own write produces, so relying on some earlier action's
 * findings here would silently drop whatever a reorder changed. A fresh
 * server-side call on THIS page means nothing is ever dropped, regardless of
 * which action last touched the changeset.
 */

interface ReviewDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function ReviewDetailPage({ params }: ReviewDetailPageProps) {
  const { id } = await params;
  const changesetId = Number(id);
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }
  if (!Number.isInteger(changesetId)) {
    notFound();
  }

  const db = getDefaultDb();
  const [changeset] = await db.select().from(changesets).where(eq(changesets.id, changesetId));
  if (!changeset) {
    notFound();
  }

  const [patches, liveCategories, liveWords, findings] = await Promise.all([
    listPatches(db, changesetId),
    db.select().from(categoriesTable),
    db.select().from(wordsTable),
    validateChangeset(db, changesetId),
  ]);

  const diffs = diffChangeset(patches, liveCategories, liveWords);
  const canPublish = session.role === 'publisher' || session.role === 'admin';
  const canReturnToDraft = canPublish || session.email === changeset.author;

  return (
    <ReviewDetail
      changesetId={changeset.id}
      author={changeset.author}
      status={changeset.status}
      diffs={diffs}
      findings={findings}
      canPublish={canPublish}
      canReturnToDraft={canReturnToDraft}
    />
  );
}
