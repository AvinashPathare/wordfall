import { wordSchema } from '@wordfall/content-schema';
import type { Db } from '../db';
import { HttpError, requireRole } from '../guards';
import { effectiveWords, openDraftFor, upsertPatch } from '../changesets';
import type { Patch } from '../changesets';
import { deriveUniqueId, slugify } from '../../lib/id';
import { suggestDifficulty } from '../../lib/suggest-difficulty';
import type { Difficulty } from '../../lib/suggest-difficulty';
import type { WordRow } from '../materialize';
import type { Session } from '../session';
import { validateChangeset } from '../validate-changeset';
import type { Finding } from '../validate-changeset';

/**
 * E3: word CRUD core — mirrors `categories.ts`'s shape exactly (see that
 * file's module docstring for the full rationale, which applies unchanged
 * here): every mutation writes a `changeset_items` patch, never `words`
 * itself (plan Global Constraint: "Tables = last-published state ONLY"),
 * every entry point is `requireRole(session, 'editor')`-guarded (401 for no
 * session; no 403 case, `editor` being the lowest rank), and contains no
 * `'use server'` directive — the real Server Action wrappers live in the
 * sibling `word-server-actions.ts` (file-level `'use server'`), for the same
 * client/server-bundle-boundary reason `categories.ts`'s docstring explains.
 */

export interface WordFormInput {
  text: string;
  hint: string;
  /** `''` means "auto" — `suggestDifficulty(text)` fills it in; any other value is an explicit editor choice, always respected verbatim (never routed through the suggester). */
  difficulty: Difficulty | '';
  enabled: boolean;
}

/** `findings`: E5's `validateChangeset` result for the whole changeset, re-run after this mutation's patch write lands — OPTIONAL, see `categories.ts`'s `CategoryActionResult` docstring for the full rationale (additive to this result shape, unchanged otherwise; `validateWordFields`'s own pre-write `{ ok: true }` never populates it either, only a real patch write does). */
export type WordActionResult = { ok: true; findings?: Finding[] } | { ok: false; fieldErrors: Record<string, string> };

type WordSchemaParseResult = ReturnType<typeof wordSchema.safeParse>;
type WordSchemaFailure = Extract<WordSchemaParseResult, { success: false }>;

/** First issue per field (zod may report several per field; the form only has room to show one). Issues with no path (rare) fall under `'form'`. */
function fieldErrorsFrom(error: WordSchemaFailure['error']): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? 'form');
    if (!(field in fieldErrors)) {
      fieldErrors[field] = issue.message;
    }
  }
  return fieldErrors;
}

/** The full desired `words` row state a patch upsert carries — same field names as the Drizzle row (plan Global Constraint: patch = full desired row state). */
interface WordFields {
  id: string;
  categoryId: string;
  text: string;
  hint: string;
  difficulty: Difficulty;
  enabled: boolean;
}

/** Resolves the "auto" difficulty option (`''`) to `suggestDifficulty(text)`; an explicit editor choice passes through untouched. */
function resolveDifficulty(text: string, difficulty: Difficulty | ''): Difficulty {
  return difficulty === '' ? suggestDifficulty(text) : difficulty;
}

/** Validates `fields` through the actual `wordSchema` (never a re-implementation) — charset/length/whitespace errors surface as field errors, same shape as `categories.ts`'s `validateCategoryFields`. */
function validateWordFields(fields: WordFields): WordActionResult {
  const parsed = wordSchema.safeParse(fields);
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFrom(parsed.error) };
  }
  return { ok: true };
}

/** The jsonb `changeset_items.patch` shape for `fields` — same field names as the Drizzle `words` row. */
function patchFromFields(fields: WordFields): Patch {
  return {
    id: fields.id,
    categoryId: fields.categoryId,
    text: fields.text,
    hint: fields.hint,
    difficulty: fields.difficulty,
    enabled: fields.enabled,
  };
}

async function writeWordPatch(db: Db, changesetId: number, fields: WordFields): Promise<WordActionResult> {
  const validation = validateWordFields(fields);
  if (!validation.ok) {
    return validation;
  }

  await upsertPatch(db, changesetId, 'word', fields.id, patchFromFields(fields));

  return { ok: true, findings: await validateChangeset(db, changesetId) };
}

function requireEffectiveWord(effective: WordRow[], id: string): WordRow {
  const current = effective.find((word) => word.id === id);
  if (!current) {
    throw new HttpError(404, `No word "${id}" in the effective view.`);
  }
  return current;
}

/** `deriveUniqueId`'s base for a word: "category id + slugified text" (plan Task E3 ground truth), namespacing every word id by its owning category so ids never collide across categories even before any uniqueness suffixing. */
function wordIdBase(categoryId: string, text: string): string {
  const slug = slugify(text);
  return `${categoryId}-${slug.length > 0 ? slug : 'word'}`;
}

/** Creates a new word (in `categoryId`) as a `word` patch. Derives `id` from `categoryId` + slugified `input.text`, unique against `categoryId`'s effective view. */
export async function createWord(
  db: Db,
  session: Session | null,
  categoryId: string,
  input: WordFormInput,
): Promise<WordActionResult> {
  const actor = requireRole(session, 'editor');
  const changesetId = await openDraftFor(db, actor);
  const effective = await effectiveWords(db, changesetId, categoryId);

  const id = deriveUniqueId(wordIdBase(categoryId, input.text), effective.map((word) => word.id));
  const difficulty = resolveDifficulty(input.text, input.difficulty);

  return writeWordPatch(db, changesetId, {
    id,
    categoryId,
    text: input.text,
    hint: input.hint,
    difficulty,
    enabled: input.enabled,
  });
}

/** Edits an existing word (by its effective-view id, within `categoryId`) as a patch — `id`/`categoryId` carry over from the current effective row untouched; only the form's own fields (`text`/`hint`/`difficulty`/`enabled`) change. */
export async function updateWord(
  db: Db,
  session: Session | null,
  categoryId: string,
  input: WordFormInput & { id: string },
): Promise<WordActionResult> {
  const actor = requireRole(session, 'editor');
  const changesetId = await openDraftFor(db, actor);
  const effective = await effectiveWords(db, changesetId, categoryId);
  const current = requireEffectiveWord(effective, input.id);

  const difficulty = resolveDifficulty(input.text, input.difficulty);

  return writeWordPatch(db, changesetId, {
    id: current.id,
    categoryId: current.categoryId,
    text: input.text,
    hint: input.hint,
    difficulty,
    enabled: input.enabled,
  });
}

/** Marks a word deleted: writes `{"deleted":true}` for `id` — the live `words` row is untouched, only hidden from the effective view (`effectiveWords`) until this draft publishes. */
export async function deleteWord(db: Db, session: Session | null, categoryId: string, id: string): Promise<void> {
  const actor = requireRole(session, 'editor');
  const changesetId = await openDraftFor(db, actor);
  const effective = await effectiveWords(db, changesetId, categoryId);
  requireEffectiveWord(effective, id);
  await upsertPatch(db, changesetId, 'word', id, { deleted: true });
}
