import { eq } from 'drizzle-orm';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { categories as categoriesTable, words as wordsTable } from '../../../../../../../drizzle/schema';
import {
  effectiveCategories,
  effectiveWords,
  findOpenDraftFor,
  sortCategoryRows,
} from '../../../../../../../src/server/changesets';
import { getDefaultDb } from '../../../../../../../src/server/default-db';
import { HttpError, requireRole } from '../../../../../../../src/server/guards';
import { getSession } from '../../../../../../../src/server/session';
import { WordPreviewBoard } from './word-preview-board';

/**
 * E7 (F-CMS-06 — "the monorepo's payoff moment"): renders `@wordfall/word-board`
 * — the SAME component apps/web's `Play` screen renders — against one word,
 * masked exactly as a real round would mask it, with a control to step
 * through the reveal one letter at a time. Reads through the changeset
 * overlay (`effectiveCategories`/`effectiveWords`, mirroring
 * `categories/[id]/words/page.tsx` exactly — see that file's own docstring
 * for the fuller overlay rationale) rather than the live tables directly, so
 * an editor previewing a still-unpublished edit sees exactly how the NEW
 * text would mask, not the last-published one — the whole point of an
 * in-editor preview.
 *
 * Gated at `'editor'` (the lowest rank), NOT `'publisher'` — this is a
 * read-only visualization of a word an editor is already allowed to edit,
 * not a publish action. In-page 403 (not a redirect), mirroring
 * `/review/page.tsx`'s pattern (`(cms)/layout.tsx` already guarantees a
 * session exists; `requireRole` here is advisory for the page render only —
 * this route has no server action of its own, the board below is entirely a
 * client-side simulation once mounted).
 */
interface WordPreviewPageProps {
  params: Promise<{ id: string; wordId: string }>;
}

export default async function WordPreviewPage({ params }: WordPreviewPageProps) {
  const { id: categoryId, wordId } = await params;
  const session = await getSession();

  let editorSession;
  try {
    editorSession = requireRole(session, 'editor');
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
  const [liveCategoryRows, liveWordRows, changesetId] = await Promise.all([
    db.select().from(categoriesTable),
    db.select().from(wordsTable).where(eq(wordsTable.categoryId, categoryId)),
    findOpenDraftFor(db, editorSession),
  ]);

  const effectiveCategoryList = changesetId
    ? await effectiveCategories(db, changesetId)
    : sortCategoryRows(liveCategoryRows);
  const category = effectiveCategoryList.find((row) => row.id === categoryId);
  if (!category) {
    notFound();
  }

  const effectiveWordList = changesetId ? await effectiveWords(db, changesetId, categoryId) : liveWordRows;
  const word = effectiveWordList.find((row) => row.id === wordId);
  if (!word) {
    notFound();
  }

  return (
    <div className="wf-preview-page">
      <p>
        <Link href={`/categories/${categoryId}/words`}>← Back to {category.name} words</Link>
      </p>
      <h1>
        {category.emoji} Preview: {word.text}
      </h1>
      <p className="wf-preview-hint">Hint: {word.hint}</p>
      <WordPreviewBoard word={{ id: word.id, text: word.text }} categoryColor={category.color} />
    </div>
  );
}
