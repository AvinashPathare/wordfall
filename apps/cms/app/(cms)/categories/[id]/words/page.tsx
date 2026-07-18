import { eq } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import { categories as categoriesTable, words as wordsTable } from '../../../../../drizzle/schema';
import {
  effectiveCategories,
  effectiveWords,
  findOpenDraftFor,
  listPatches,
  sortCategoryRows,
} from '../../../../../src/server/changesets';
import { getDefaultDb } from '../../../../../src/server/default-db';
import { getSession } from '../../../../../src/server/session';
import { WordsBoard } from './words-board';
import type { WordViewRow } from './types';

/**
 * E3: the word editor screen (plan Task E3), one category's words at
 * `/categories/[id]/words`. Mirrors `categories/page.tsx` exactly (see that
 * file's docstring for the fuller rationale, unchanged here): every read
 * goes through the changeset overlay (`effectiveWords`, plus
 * `effectiveCategories` just to resolve this category's own name/emoji for
 * the header), no write ever touches `categories`/`words` (every mutation is
 * a `src/server/actions/words.ts` Server Action patching `changeset_items`
 * exclusively), and the dev-login-only `<script id="e2e-live-words">`
 * re-serves this render's own already-fetched live `words` rows (filtered
 * to this category) so `e2e/words.spec.ts` can assert the patches-not-tables
 * invariant without opening a second DB connection.
 *
 * Reads the session's draft via `findOpenDraftFor` (a read), not
 * `openDraftFor` (which creates one) — merely VIEWING this page must never
 * write a `changesets` row, same as the categories screen.
 */
function escapeForInlineScript(json: string): string {
  return json.replace(/</g, '\\u003c');
}

interface CategoryWordsPageProps {
  params: Promise<{ id: string }>;
}

export default async function CategoryWordsPage({ params }: CategoryWordsPageProps) {
  const { id: categoryId } = await params;
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const db = getDefaultDb();
  const [liveCategoryRows, liveWordRows, changesetId] = await Promise.all([
    db.select().from(categoriesTable),
    db.select().from(wordsTable).where(eq(wordsTable.categoryId, categoryId)),
    findOpenDraftFor(db, session),
  ]);

  const effectiveCategoryList = changesetId
    ? await effectiveCategories(db, changesetId)
    : sortCategoryRows(liveCategoryRows);
  const category = effectiveCategoryList.find((row) => row.id === categoryId);
  if (!category) {
    notFound();
  }

  const patches = changesetId ? await listPatches(db, changesetId) : [];
  const patchByEntityId = new Map(
    patches.filter((patch) => patch.entity === 'word').map((patch) => [patch.entityId, patch.patch]),
  );
  const liveIds = new Set(liveWordRows.map((row) => row.id));

  const effective = changesetId
    ? await effectiveWords(db, changesetId, categoryId)
    : [...liveWordRows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const rows: WordViewRow[] = effective.map((word) => {
    const patch = patchByEntityId.get(word.id);
    const status: WordViewRow['status'] = patch ? (liveIds.has(word.id) ? 'edited' : 'new') : 'unchanged';
    return { ...word, status };
  });

  const pendingDeletions = liveWordRows.filter((row) => {
    const patch = patchByEntityId.get(row.id);
    return patch !== undefined && (patch as { deleted?: unknown }).deleted === true;
  });

  const devLoginActive = process.env.AUTH_DEV_LOGIN === '1' && process.env.NODE_ENV !== 'production';

  return (
    <>
      <WordsBoard
        categoryId={category.id}
        categoryName={category.name}
        categoryEmoji={category.emoji}
        words={rows}
        pendingDeletions={pendingDeletions}
      />
      {devLoginActive ? (
        <script
          type="application/json"
          id="e2e-live-words"
          dangerouslySetInnerHTML={{ __html: escapeForInlineScript(JSON.stringify(liveWordRows)) }}
        />
      ) : null}
    </>
  );
}
