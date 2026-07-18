import { notFound, redirect } from 'next/navigation';
import { categories as categoriesTable } from '../../../../../drizzle/schema';
import { effectiveCategories, findOpenDraftFor, sortCategoryRows } from '../../../../../src/server/changesets';
import { getDefaultDb } from '../../../../../src/server/default-db';
import { getSession } from '../../../../../src/server/session';
import { ImportForm } from './import-form';

/**
 * E4: the bulk CSV import screen (plan Task E4), one category's
 * `/categories/[id]/import`. Mirrors `words/page.tsx`'s own shape (see that
 * file's docstring for the fuller rationale, unchanged here): resolves the
 * category through the changeset overlay (`effectiveCategories`) rather
 * than the live `categories` table directly, so an in-draft category rename
 * is reflected here too, and reads the session's draft via `findOpenDraftFor`
 * (a read, never `openDraftFor`) — merely viewing this page must never
 * create a `changesets` row. The actual import write happens entirely
 * inside `importWordsCsvAction` (`src/server/actions/import-server-actions.ts`),
 * which `ImportForm` binds to.
 */

interface CategoryImportPageProps {
  params: Promise<{ id: string }>;
}

export default async function CategoryImportPage({ params }: CategoryImportPageProps) {
  const { id: categoryId } = await params;
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const db = getDefaultDb();
  const [liveCategoryRows, changesetId] = await Promise.all([
    db.select().from(categoriesTable),
    findOpenDraftFor(db, session),
  ]);

  const effectiveCategoryList = changesetId
    ? await effectiveCategories(db, changesetId)
    : sortCategoryRows(liveCategoryRows);
  const category = effectiveCategoryList.find((row) => row.id === categoryId);
  if (!category) {
    notFound();
  }

  return <ImportForm categoryId={category.id} categoryName={category.name} categoryEmoji={category.emoji} />;
}
