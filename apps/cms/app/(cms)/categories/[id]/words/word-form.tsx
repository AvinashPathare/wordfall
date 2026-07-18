'use client';

import { useActionState, useEffect, useState } from 'react';
import { createWordAction, updateWordAction } from '../../../../../src/server/actions/word-server-actions';
import type { WordActionResult } from '../../../../../src/server/actions/words';
import { suggestDifficulty } from '../../../../../src/lib/suggest-difficulty';

const INITIAL_STATE: WordActionResult = { ok: true };

type DifficultyChoice = '' | 'easy' | 'medium' | 'hard';

interface WordFormWord {
  id: string;
  text: string;
  hint: string;
  difficulty: 'easy' | 'medium' | 'hard';
  enabled: boolean;
}

interface WordFormProps {
  mode: 'create' | 'edit';
  categoryId: string;
  word?: WordFormWord;
  /** Called once a save succeeds — the create form resets itself; the caller uses this to know a fresh word landed. */
  onSaved?: () => void;
}

/**
 * Create/edit form for one word row (mirrors `categories/category-form.tsx`
 * exactly — same create/edit split bound via `useActionState`, same
 * `INITIAL_STATE` reference-compare idiom to avoid the React 19 Strict Mode
 * double-invoke bug that file's docstring explains in full). Rendered as a
 * `<form>` whose children flow directly into the parent row's flex layout
 * (`.wf-word-row form { display: contents }` in `globals.css`) rather than
 * a boxed card, since this IS one row of the words "table".
 *
 * The difficulty `<select>`'s "Auto" option (`''`) shows a live,
 * client-side preview of `suggestDifficulty(text)` right under it — the
 * exact same pure function the server applies when the editor submits with
 * difficulty left on "Auto" (`words.ts`'s `resolveDifficulty`) — so the
 * editor sees the suggestion before saving, but the server is what actually
 * decides and persists it; an explicit non-"Auto" selection is always sent
 * and respected verbatim, never routed through the suggester.
 */
export function WordForm({ mode, categoryId, word, onSaved }: WordFormProps) {
  const action = mode === 'create' ? createWordAction : updateWordAction;
  const [state, formAction, pending] = useActionState(action, INITIAL_STATE);

  const [text, setText] = useState(word?.text ?? '');
  const [hint, setHint] = useState(word?.hint ?? '');
  const [difficulty, setDifficulty] = useState<DifficultyChoice>(word?.difficulty ?? '');
  const [enabled, setEnabled] = useState(word?.enabled ?? true);

  // See `category-form.tsx`'s docstring for why this compares `state` by
  // REFERENCE against the stable `INITIAL_STATE` constant rather than a
  // mutable ref flag: it's what distinguishes "never submitted yet" from a
  // real successful submit, even across React 19 Strict Mode's dev-only
  // double mount.
  useEffect(() => {
    if (state === INITIAL_STATE) return;
    if (!state.ok) return;
    if (mode === 'create') {
      setText('');
      setHint('');
      setDifficulty('');
      setEnabled(true);
    }
    onSaved?.();
  }, [state]);

  const fieldErrors = state.ok ? {} : state.fieldErrors;
  const fieldId = (field: string) => `word-${mode}-${word?.id ?? 'new'}-${field}`;
  const suggestion = suggestDifficulty(text);

  return (
    <form
      action={formAction}
      aria-label={mode === 'create' ? 'New word' : `Edit word ${word?.text ?? ''}`}
    >
      <input type="hidden" name="categoryId" value={categoryId} />
      {mode === 'edit' && word ? <input type="hidden" name="id" value={word.id} /> : null}

      <div className="wf-word-cell-text">
        <label htmlFor={fieldId('text')}>Text</label>
        <input
          id={fieldId('text')}
          name="text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={24}
          required
        />
        {fieldErrors.text ? (
          <p className="wf-error" role="alert">
            {fieldErrors.text}
          </p>
        ) : null}
      </div>

      <div className="wf-word-cell-hint">
        <label htmlFor={fieldId('hint')}>Hint</label>
        <input
          id={fieldId('hint')}
          name="hint"
          value={hint}
          onChange={(event) => setHint(event.target.value)}
          maxLength={120}
        />
        {fieldErrors.hint ? (
          <p className="wf-error" role="alert">
            {fieldErrors.hint}
          </p>
        ) : null}
      </div>

      <div className="wf-word-cell-difficulty">
        <label htmlFor={fieldId('difficulty')}>Difficulty</label>
        <select
          id={fieldId('difficulty')}
          name="difficulty"
          value={difficulty}
          onChange={(event) => setDifficulty(event.target.value as DifficultyChoice)}
        >
          <option value="">Auto</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
        {difficulty === '' ? <p className="wf-word-difficulty-hint">Suggested: {suggestion}</p> : null}
        {fieldErrors.difficulty ? (
          <p className="wf-error" role="alert">
            {fieldErrors.difficulty}
          </p>
        ) : null}
      </div>

      <div className="wf-word-cell-enabled">
        <label htmlFor={fieldId('enabled')}>
          <input
            id={fieldId('enabled')}
            type="checkbox"
            name="enabled"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          {' '}Enabled
        </label>
      </div>

      <div className="wf-word-cell-actions">
        <button type="submit" className="wf-button-secondary" disabled={pending}>
          {pending ? 'Saving…' : mode === 'create' ? 'Add word' : 'Save'}
        </button>
      </div>
    </form>
  );
}
