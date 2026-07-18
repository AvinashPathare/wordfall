'use server';

import { revalidatePath } from 'next/cache';
import { getDefaultDb } from '../default-db';
import { getSession } from '../session';
import { importWordsCsv } from './import';
import type { ImportWordsCsvResult } from './import';

/**
 * E4: the REAL Server Action `app/(cms)/categories/[id]/import`'s Client
 * Component binds to — mirrors `word-server-actions.ts`/
 * `category-server-actions.ts` exactly (file-level `'use server'`, a thin
 * resolve-session/resolve-db wrapper around `import.ts`'s real, injectable,
 * unit-tested `importWordsCsv` — see those files' module docstrings for the
 * full client/server-bundle-boundary rationale, unchanged here). Deliberately
 * does NOT call `revalidatePath` on a failed import (all-or-nothing means
 * nothing changed, so nothing to revalidate); a successful import
 * revalidates the category's `/words` screen, which is where the import
 * report links the editor back to.
 */

export type ImportWordsCsvActionResult = ImportWordsCsvResult;

/** Bound to the CSV import form via `useActionState` (hence the leading `prevState` param). */
export async function importWordsCsvAction(
  _prevState: ImportWordsCsvActionResult,
  formData: FormData,
): Promise<ImportWordsCsvActionResult> {
  const session = await getSession();
  const categoryId = String(formData.get('categoryId') ?? '');
  const csvText = String(formData.get('csv') ?? '');
  const result = await importWordsCsv(getDefaultDb(), session, categoryId, csvText);
  if ('imported' in result) {
    revalidatePath(`/categories/${categoryId}/words`);
  }
  return result;
}
