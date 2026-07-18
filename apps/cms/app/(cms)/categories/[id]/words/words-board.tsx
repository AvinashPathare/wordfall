'use client';

import Link from 'next/link';
import type { WordRow } from '../../../../../src/server/materialize';
import { WordForm } from './word-form';
import { WordRowItem } from './word-row';
import type { WordViewRow } from './types';

interface WordsBoardProps {
  categoryId: string;
  categoryName: string;
  categoryEmoji: string;
  words: WordViewRow[];
  pendingDeletions: WordRow[];
}

/**
 * Client-side shell for one category's `/categories/[id]/words` screen —
 * mirrors `categories/categories-board.tsx`'s shape: an inline-edit "table"
 * (flex rows, see `globals.css`'s `.wf-word-row` docstring for why not a
 * literal `<table>`), an always-visible "add a word" row at the bottom, and
 * a read-only pending-deletions strip. No client-side reconciled `items`
 * state (unlike the drag-reorder category board) — every row's own
 * `WordForm`/delete `<form>` calls `revalidatePath`, which re-renders the
 * Server Component parent (`page.tsx`) and flows fresh `words` props down.
 */
export function WordsBoard({ categoryId, categoryName, categoryEmoji, words, pendingDeletions }: WordsBoardProps) {
  return (
    <div className="wf-words-board">
      <div className="wf-words-header">
        <Link className="wf-nav-link" href="/categories">
          ← Categories
        </Link>
      </div>
      <div className="wf-words-header">
        <h1>
          {categoryEmoji} {categoryName} — Words
        </h1>
        {/* E4 (task boundary note: only this one link was added to this E3 file — the write-side stays in src/server/actions/import.ts). */}
        <Link className="wf-button-secondary" href={`/categories/${categoryId}/import`}>Import CSV</Link>
      </div>

      <div className="wf-words-table">
        <div className="wf-word-row wf-word-row-labels" aria-hidden="true">
          <span className="wf-word-cell-text">Text</span>
          <span className="wf-word-cell-hint">Hint</span>
          <span className="wf-word-cell-difficulty">Difficulty</span>
          <span className="wf-word-cell-enabled">Enabled</span>
          <span className="wf-word-cell-status">Status</span>
          <span className="wf-word-cell-actions">Actions</span>
        </div>

        {words.map((word) => (
          <WordRowItem key={word.id} categoryId={categoryId} word={word} />
        ))}
        {words.length === 0 ? <p className="wf-empty">No words yet — add one below.</p> : null}
      </div>

      <div className="wf-word-create">
        <h2>Add a word</h2>
        <div className="wf-word-row">
          <WordForm mode="create" categoryId={categoryId} />
        </div>
      </div>

      {pendingDeletions.length > 0 ? (
        <div className="wf-pending-deletions">
          <h2>Pending deletions</h2>
          <ul className="wf-category-list wf-category-list-readonly">
            {pendingDeletions.map((word) => (
              <li key={word.id} className="wf-category-card wf-category-card-deleted" data-word-id={word.id}>
                <span className="wf-category-name">{word.text}</span>
                <span className="wf-badge wf-badge-deleted">Deleted · Draft</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
