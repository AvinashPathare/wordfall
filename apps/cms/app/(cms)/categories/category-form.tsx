'use client';

import { useActionState, useEffect, useState } from 'react';
import { contrastRatio, tokens } from '@wordfall/design-tokens';
import { createCategoryAction, updateCategoryAction } from '../../../src/server/actions/category-server-actions';
import type { CategoryActionResult } from '../../../src/server/actions/categories';
import { MIN_CONTRAST_RATIO } from '../../../src/lib/contrast-rule';
import { ContrastMeter } from './contrast-meter';
import { EmojiPicker } from './emoji-picker';

const HEX_6_RE = /^#[0-9A-Fa-f]{6}$/;
const DEFAULT_EMOJI = '🙂';
const DEFAULT_COLOR = '#A78BFA';
const INITIAL_STATE: CategoryActionResult = { ok: true };

interface CategoryFormCategory {
  id: string;
  name: string;
  emoji: string;
  color: string;
  enabled: boolean;
}

interface CategoryFormProps {
  mode: 'create' | 'edit';
  category?: CategoryFormCategory;
  /** Called once a save succeeds — the create form resets itself; the caller (`CategoryRowItem`) uses this to close edit mode. */
  onSaved?: () => void;
}

/**
 * Create/edit form shared by both flows (`mode` picks the bound Server
 * Action). Field errors come back from the server (`categorySchema` shape
 * errors, plus the WCAG contrast rule — see
 * `src/server/actions/categories.ts`'s `validateCategoryFields`) via
 * `useActionState`; the `ContrastMeter` below is a live, client-side
 * preview of that SAME rule so an editor sees it fail before ever
 * submitting, but the submit button being disabled is advisory only — the
 * server re-checks unconditionally.
 */
export function CategoryForm({ mode, category, onSaved }: CategoryFormProps) {
  const action = mode === 'create' ? createCategoryAction : updateCategoryAction;
  const [state, formAction, pending] = useActionState(action, INITIAL_STATE);

  const [name, setName] = useState(category?.name ?? '');
  const [emoji, setEmoji] = useState(category?.emoji ?? DEFAULT_EMOJI);
  const [color, setColor] = useState(category?.color ?? DEFAULT_COLOR);
  const [enabled, setEnabled] = useState(category?.enabled ?? true);

  const ratio = HEX_6_RE.test(color) ? contrastRatio(color, tokens.color.night) : 0;
  const passesContrast = ratio >= MIN_CONTRAST_RATIO;

  // `useActionState`'s `state` starts out === `INITIAL_STATE` (`{ ok: true
  // }`, a stable module-level constant) before any submission has ever
  // happened — indistinguishable, BY SHAPE, from a real successful submit's
  // result. Without this guard the effect below fires on every mount (React
  // always runs effects after the first render, not just on updates) and
  // immediately calls `onSaved?.()`, e.g. closing a freshly-opened create
  // form the instant it appears. Compare by REFERENCE (not a `useRef`
  // "is this the first run" flag — React 19 Strict Mode's dev-only
  // mount→cleanup→remount double-invoke defeats a mutable ref guard, since
  // it flips `.current` on the first simulated mount and never resets it for
  // the second) — `state` only ever stops being `INITIAL_STATE` once
  // `formAction` has actually dispatched and resolved with a NEW object.
  useEffect(() => {
    if (state === INITIAL_STATE) return;
    if (!state.ok) return;
    if (mode === 'create') {
      setName('');
      setEmoji(DEFAULT_EMOJI);
      setColor(DEFAULT_COLOR);
      setEnabled(true);
    }
    onSaved?.();
    // Deliberately keyed on `state` alone (a fresh submit's result object,
    // by identity) — `onSaved`/`mode` are stable for the lifetime of one
    // form instance, and this project doesn't run the `react-hooks` lint
    // plugin to enforce an exhaustive array anyway.
  }, [state]);

  const fieldErrors = state.ok ? {} : state.fieldErrors;
  const fieldId = (field: string) => `category-${mode}-${category?.id ?? 'new'}-${field}`;

  return (
    <form action={formAction} className="wf-card wf-category-form" aria-label={mode === 'create' ? 'New category' : 'Edit category'}>
      {mode === 'edit' && category ? <input type="hidden" name="id" value={category.id} /> : null}

      <div className="wf-field">
        <label htmlFor={fieldId('name')}>Name</label>
        <input
          id={fieldId('name')}
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={40}
          required
        />
        {fieldErrors.name ? (
          <p className="wf-error" role="alert">
            {fieldErrors.name}
          </p>
        ) : null}
      </div>

      <div className="wf-field">
        <span>Emoji</span>
        <input type="hidden" name="emoji" value={emoji} />
        <EmojiPicker value={emoji} onChange={setEmoji} />
        {fieldErrors.emoji ? (
          <p className="wf-error" role="alert">
            {fieldErrors.emoji}
          </p>
        ) : null}
      </div>

      <div className="wf-field">
        <label htmlFor={fieldId('color')}>Color</label>
        <div className="wf-color-row">
          <input
            type="color"
            value={HEX_6_RE.test(color) ? color : DEFAULT_COLOR}
            onChange={(event) => setColor(event.target.value)}
            aria-hidden="true"
            tabIndex={-1}
          />
          <input
            id={fieldId('color')}
            name="color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
            maxLength={7}
            placeholder="#RRGGBB"
          />
        </div>
        <ContrastMeter color={color} ratio={ratio} passes={passesContrast} minRatio={MIN_CONTRAST_RATIO} />
        {fieldErrors.color ? (
          <p className="wf-error" role="alert">
            {fieldErrors.color}
          </p>
        ) : null}
      </div>

      <div className="wf-field wf-field-inline">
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

      <button type="submit" className="wf-button" disabled={pending || !passesContrast}>
        {pending ? 'Saving…' : mode === 'create' ? 'Add category' : 'Save changes'}
      </button>
    </form>
  );
}
