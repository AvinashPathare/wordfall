'use client';

import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';
import { importWordsCsvAction } from '../../../../../src/server/actions/import-server-actions';
import type { ImportWordsCsvActionResult } from '../../../../../src/server/actions/import-server-actions';

const INITIAL_STATE: ImportWordsCsvActionResult = { imported: 0 };
const PLACEHOLDER = 'text,hint,difficulty\nDOG,A loyal pet,easy\nCAT,,\n';

interface ImportFormProps {
  categoryId: string;
  categoryName: string;
  categoryEmoji: string;
}

/**
 * The CSV import form for one category — a plain textarea (papaparse-
 * friendly, and e2e-friendly: no real file chooser dialog to drive) bound to
 * `importWordsCsvAction` via `useActionState`. All-or-nothing (F-CMS-03):
 * a successful submit shows how many words landed and links back to the
 * words screen; a failed one shows EVERY bad row (not just the first) in a
 * table of `{row, reason}` — `row` is the 1-based physical line number,
 * header counted as row 1 (see `src/server/csv-import.ts`'s module
 * docstring for the frozen numbering contract this table surfaces verbatim)
 * — and nothing was imported.
 *
 * `state === INITIAL_STATE` is the same reference-compare idiom
 * `category-form.tsx`/`word-form.tsx` use to distinguish "never submitted
 * yet" from a real result, including across React 19 Strict Mode's dev-only
 * double mount — see that file's docstring for the full rationale.
 */
export function ImportForm({ categoryId, categoryName, categoryEmoji }: ImportFormProps) {
  const [state, formAction, pending] = useActionState(importWordsCsvAction, INITIAL_STATE);
  const [csv, setCsv] = useState('');

  useEffect(() => {
    if (state === INITIAL_STATE) return;
    if ('imported' in state) {
      setCsv('');
    }
  }, [state]);

  const submitted = state !== INITIAL_STATE;
  const errors = submitted && 'errors' in state ? state.errors : [];
  const importedCount = submitted && 'imported' in state ? state.imported : null;

  return (
    <div className="wf-words-board">
      <div className="wf-words-header">
        <Link className="wf-nav-link" href={`/categories/${categoryId}/words`}>
          ← {categoryEmoji} {categoryName} words
        </Link>
      </div>
      <div className="wf-words-header">
        <h1>Import words from CSV</h1>
      </div>

      <p className="wf-empty">
        Header row required, exactly <code>text,hint,difficulty</code>. Leave <code>difficulty</code> empty to
        auto-suggest it. Every row must be valid for anything to import — a single bad row blocks the whole file
        and nothing is written.
      </p>

      <form action={formAction} aria-label="Import words CSV" className="wf-card wf-import-form">
        <input type="hidden" name="categoryId" value={categoryId} />
        <div className="wf-field">
          <label htmlFor="import-csv">CSV text</label>
          <textarea
            id="import-csv"
            name="csv"
            value={csv}
            onChange={(event) => setCsv(event.target.value)}
            rows={12}
            placeholder={PLACEHOLDER}
            required
          />
        </div>
        <button type="submit" className="wf-button" disabled={pending}>
          {pending ? 'Importing…' : 'Import'}
        </button>
      </form>

      {importedCount !== null ? (
        <div className="wf-card wf-import-success" role="status">
          <p>
            Imported {importedCount} word{importedCount === 1 ? '' : 's'}.
          </p>
          <Link className="wf-button-secondary" href={`/categories/${categoryId}/words`}>
            View words
          </Link>
        </div>
      ) : null}

      {errors.length > 0 ? (
        <div className="wf-card wf-import-errors" role="alert">
          <h2>
            {errors.length} row{errors.length === 1 ? '' : 's'} failed validation — nothing was imported
          </h2>
          <table className="wf-table">
            <thead>
              <tr>
                <th>Row</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {errors.map((error) => (
                <tr key={error.row} data-import-error-row={error.row}>
                  <td>{error.row}</td>
                  <td>{error.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
