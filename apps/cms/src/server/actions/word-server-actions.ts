'use server';

import { revalidatePath } from 'next/cache';
import { getDefaultDb } from '../default-db';
import { getSession } from '../session';
import { createWord, deleteWord, updateWord } from './words';
import type { WordActionResult, WordFormInput } from './words';

/**
 * E3: the REAL Server Actions `app/(cms)/categories/[id]/words`'s Client
 * Components bind to — mirrors `category-server-actions.ts` exactly (file-
 * level `'use server'`, thin resolve-session/resolve-db/revalidate wrappers
 * around `words.ts`'s real, injectable, unit-tested core functions — see
 * that file's module docstring for the full client/server-bundle-boundary
 * rationale, unchanged here).
 */

const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;

function isDifficulty(value: unknown): value is (typeof DIFFICULTIES)[number] {
  return typeof value === 'string' && (DIFFICULTIES as readonly string[]).includes(value);
}

function parseWordFormData(formData: FormData): WordFormInput {
  const difficulty = formData.get('difficulty');
  return {
    text: String(formData.get('text') ?? ''),
    hint: String(formData.get('hint') ?? ''),
    difficulty: isDifficulty(difficulty) ? difficulty : '',
    enabled: formData.get('enabled') === 'on' || formData.get('enabled') === 'true',
  };
}

/** Bound to a category's "new word" row via `useActionState` (hence the leading `prevState` param). */
export async function createWordAction(_prevState: WordActionResult, formData: FormData): Promise<WordActionResult> {
  const session = await getSession();
  const categoryId = String(formData.get('categoryId') ?? '');
  const result = await createWord(getDefaultDb(), session, categoryId, parseWordFormData(formData));
  if (result.ok) {
    revalidatePath(`/categories/${categoryId}/words`);
  }
  return result;
}

/** Bound to an existing word row's inline-edit form via `useActionState`. */
export async function updateWordAction(_prevState: WordActionResult, formData: FormData): Promise<WordActionResult> {
  const session = await getSession();
  const categoryId = String(formData.get('categoryId') ?? '');
  const id = String(formData.get('id') ?? '');
  const result = await updateWord(getDefaultDb(), session, categoryId, { id, ...parseWordFormData(formData) });
  if (result.ok) {
    revalidatePath(`/categories/${categoryId}/words`);
  }
  return result;
}

/** Bound to a word row's delete form. */
export async function deleteWordAction(formData: FormData): Promise<void> {
  const session = await getSession();
  const categoryId = String(formData.get('categoryId') ?? '');
  const id = String(formData.get('id') ?? '');
  await deleteWord(getDefaultDb(), session, categoryId, id);
  revalidatePath(`/categories/${categoryId}/words`);
}
