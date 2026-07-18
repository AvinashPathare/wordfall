'use server';

import { revalidatePath } from 'next/cache';
import { getDefaultDb } from '../default-db';
import { HttpError } from '../guards';
import { getSession } from '../session';
import {
  createCategory,
  deleteCategory,
  reorderCategories,
  toggleCategoryEnabled,
  updateCategory,
} from './categories';
import type { CategoryActionResult, CategoryFormInput } from './categories';

/**
 * E2: the REAL Server Actions `app/(cms)/categories`'s Client Components
 * bind to — a file-level `'use server'` directive (not function-level, see
 * `categories.ts`'s module docstring for why), which is the only way Next
 * lets a Client Component `import`/call these directly (`useActionState` in
 * `category-form.tsx`, a plain RPC call in `categories-board.tsx`'s
 * drag-reorder handler). Per React's Server Functions rule, every export
 * from a `'use server'` file must be an async function — that's why this
 * file holds nothing but the thin resolve-session/resolve-db/revalidate
 * wrappers around `categories.ts`'s real, injectable, unit-tested core
 * functions.
 */

function parseCategoryFormData(formData: FormData): CategoryFormInput {
  return {
    name: String(formData.get('name') ?? ''),
    emoji: String(formData.get('emoji') ?? ''),
    color: String(formData.get('color') ?? ''),
    enabled: formData.get('enabled') === 'on' || formData.get('enabled') === 'true',
  };
}

/** Bound to the "new category" form via `useActionState` (hence the leading `prevState` param). */
export async function createCategoryAction(
  _prevState: CategoryActionResult,
  formData: FormData,
): Promise<CategoryActionResult> {
  const session = await getSession();
  const result = await createCategory(getDefaultDb(), session, parseCategoryFormData(formData));
  if (result.ok) {
    revalidatePath('/categories');
  }
  return result;
}

/** Bound to a category's edit form via `useActionState`. */
export async function updateCategoryAction(
  _prevState: CategoryActionResult,
  formData: FormData,
): Promise<CategoryActionResult> {
  const session = await getSession();
  const id = String(formData.get('id') ?? '');
  const result = await updateCategory(getDefaultDb(), session, { id, ...parseCategoryFormData(formData) });
  if (result.ok) {
    revalidatePath('/categories');
  }
  return result;
}

/** Bound to a category row's delete form. */
export async function deleteCategoryAction(formData: FormData): Promise<void> {
  const session = await getSession();
  const id = String(formData.get('id') ?? '');
  await deleteCategory(getDefaultDb(), session, id);
  revalidatePath('/categories');
}

/** Bound to a category row's enabled-toggle form. */
export async function toggleCategoryEnabledAction(formData: FormData): Promise<void> {
  const session = await getSession();
  const id = String(formData.get('id') ?? '');
  const enabled = formData.get('enabled') === 'true';
  await toggleCategoryEnabled(getDefaultDb(), session, id, enabled);
  revalidatePath('/categories');
}

/** Called directly (an RPC, not a `<form>` submit) by the drag-reorder client component. */
export async function reorderCategoriesAction(orderedIds: string[]): Promise<void> {
  const session = await getSession();
  const result = await reorderCategories(getDefaultDb(), session, orderedIds);
  if (!result.ok) {
    // Reordering never changes `color`/shape, so every row was already valid
    // when it was created/edited — this should be unreachable in practice.
    throw new HttpError(422, 'Reorder failed validation.');
  }
  revalidatePath('/categories');
}
