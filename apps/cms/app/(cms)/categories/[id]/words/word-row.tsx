'use client';

import { deleteWordAction } from '../../../../../src/server/actions/word-server-actions';
import { WordForm } from './word-form';
import type { WordViewRow } from './types';

const STATUS_LABEL: Record<WordViewRow['status'], string> = {
  new: 'New · Draft',
  edited: 'Edited · Draft',
  unchanged: '',
};

interface WordRowItemProps {
  categoryId: string;
  word: WordViewRow;
}

/**
 * One inline-editable row for an existing word — the always-visible
 * `WordForm` (mode `'edit'`) IS the row's editor (no separate display/edit
 * toggle like `categories/category-row.tsx`'s cards use, since this table is
 * "inline-edit": every field is editable in place at all times), plus a
 * status badge and a separate delete `<form>` (delete can't live inside
 * `WordForm`'s own `<form>` — HTML forbids nested `<form>` elements).
 */
export function WordRowItem({ categoryId, word }: WordRowItemProps) {
  return (
    <div className="wf-word-row" data-word-id={word.id}>
      <WordForm mode="edit" categoryId={categoryId} word={word} />

      <div className="wf-word-cell-status">
        {STATUS_LABEL[word.status] ? (
          <span className={`wf-badge wf-badge-${word.status}`}>{STATUS_LABEL[word.status]}</span>
        ) : null}
        {!word.enabled ? <span className="wf-badge wf-badge-disabled">Disabled</span> : null}
      </div>

      <form action={deleteWordAction}>
        <input type="hidden" name="categoryId" value={categoryId} />
        <input type="hidden" name="id" value={word.id} />
        <div className="wf-word-cell-actions">
          <button type="submit" className="wf-button-secondary wf-button-danger">
            Delete
          </button>
        </div>
      </form>
    </div>
  );
}
