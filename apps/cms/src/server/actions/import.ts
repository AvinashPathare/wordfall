import { wordSchema } from '@wordfall/content-schema';
import type { Db } from '../db';
import { HttpError, requireRole } from '../guards';
import { effectiveCategories, effectiveWords, openDraftFor, upsertPatches } from '../changesets';
import type { PatchEntry } from '../changesets';
import { deriveUniqueId, slugify } from '../../lib/id';
import { suggestDifficulty } from '../../lib/suggest-difficulty';
import type { Difficulty } from '../../lib/suggest-difficulty';
import { describeSchemaIssues, normalizeWordText, parseWordsCsv } from '../csv-import';
import type { CsvRowError } from '../csv-import';
import type { CategoryRow, WordRow } from '../materialize';
import type { Session } from '../session';
import { validateChangeset } from '../validate-changeset';
import type { Finding } from '../validate-changeset';

/**
 * E4: the transactional half of bulk CSV import (plan Task E4 interfaces) —
 * `parseWordsCsv` (`../csv-import.ts`, pure, no DB) does the syntactic/
 * per-row-charset parsing; this module adds everything that needs a DB read
 * (the category's effective words, for id uniqueness AND
 * duplicate-against-existing-content detection) and is the ONLY place that
 * ever writes anything — and only when EVERY row is clean. All-or-nothing
 * (F-CMS-03): a single bad row blocks the ENTIRE file, and nothing is
 * written for it — never a partial import of "the good rows." That's
 * enforced structurally, not just by convention: `upsertPatches` (one
 * transaction) is called exactly once, at the very end, only after every
 * row in the file has been validated and turned into a patch; any row that
 * fails ANY check short-circuits before that call is ever reached, so a
 * failed import writes literally zero `changeset_items` rows (see
 * `test/import-actions.test.ts`'s "all-or-nothing" describe block, which
 * asserts this via `listPatches`, not just this function's return shape).
 *
 * No `'use server'` directive here, same reason `words.ts`/`categories.ts`
 * give in their own docstrings: the real Server Action wrapper
 * (`import-server-actions.ts`, file-level `'use server'`) is what a Client
 * Component actually imports, keeping this module's `getDefaultDb`-adjacent
 * dependencies (`postgres`, etc., pulled in transitively via `Db`) out of
 * any client bundle.
 */

export interface ImportWordsCsvSuccess {
  imported: number;
  /** E5's `validateChangeset` result for the whole changeset, re-run after the import's patches land — OPTIONAL, see `categories.ts`'s `CategoryActionResult` docstring for the full rationale (additive to this result shape, unchanged otherwise; `import-form.tsx`'s pre-submission `{ imported: 0 }` initial state never populates it). */
  findings?: Finding[];
}

export interface ImportWordsCsvFailure {
  errors: CsvRowError[];
}

export type ImportWordsCsvResult = ImportWordsCsvSuccess | ImportWordsCsvFailure;

function requireEffectiveCategory(effective: CategoryRow[], id: string): CategoryRow {
  const current = effective.find((category) => category.id === id);
  if (!current) {
    throw new HttpError(404, `No category "${id}" in the effective view.`);
  }
  return current;
}

/** Same "category id + slugified text" scheme as `words.ts`'s (unexported) `wordIdBase` — duplicated rather than imported since `words.ts` is off-limits to this workstream and doesn't export it; the actual uniqueness algorithm (`slugify`/`deriveUniqueId`) still comes from the shared `lib/id.ts`, only this one-line composition is repeated. */
function wordIdBase(categoryId: string, text: string): string {
  const slug = slugify(text);
  return `${categoryId}-${slug.length > 0 ? slug : 'word'}`;
}

/** `''` ("auto") resolves via `suggestDifficulty`; an explicit CSV value passes through verbatim — identical rule to `words.ts`'s (unexported) `resolveDifficulty`, reproduced here for the same reason as `wordIdBase` above. */
function resolveDifficulty(text: string, difficulty: Difficulty | ''): Difficulty {
  return difficulty === '' ? suggestDifficulty(text) : difficulty;
}

function mergeRowError(errorsByRow: Map<number, string[]>, row: number, reason: string): void {
  const existing = errorsByRow.get(row);
  if (existing) {
    existing.push(reason);
  } else {
    errorsByRow.set(row, [reason]);
  }
}

function flattenRowErrors(errorsByRow: Map<number, string[]>): CsvRowError[] {
  return [...errorsByRow.entries()]
    .sort(([a], [b]) => a - b)
    .map(([row, reasons]) => ({ row, reason: reasons.join('; ') }));
}

/**
 * Parses `csvText` (via `parseWordsCsv`) and, only if every row is valid,
 * writes one `word` patch per row — all inside `upsertPatches`'s single
 * transaction. `categoryId` must already exist in the effective view (404
 * otherwise, mirroring `words.ts`'s `requireEffectiveWord` guard style).
 *
 * Beyond what the pure parser already checks (charset/length/whitespace,
 * a recognized `difficulty` cell, in-file duplicate text), this layer adds
 * two more all-or-nothing gates before any write:
 *
 * 1. Duplicate-against-the-category's-effective-words: a CSV row whose
 *    normalized text (`normalizeWordText`, same case/whitespace-insensitive
 *    rule the parser uses for in-file duplicates) already belongs to an
 *    existing effective word in this category is an error on that row.
 * 2. A final full-row `wordSchema` re-validation of the ASSEMBLED candidate
 *    (real derived `id`, `categoryId`, resolved `difficulty`, `enabled:
 *    true`) — the parser could only check `text`/`hint` in isolation since
 *    `id` doesn't exist until this layer derives it; this closes that gap
 *    (e.g. a pathologically long category id pushing a derived id past
 *    `wordSchema`'s own 64-char max) rather than ever letting a
 *    schema-violating patch through.
 *
 * `id`s are derived sequentially in file order — "category id + slugified
 * text", unique against the effective view AND every id already derived
 * earlier in this same import (`words.ts`'s `createWord` scheme, applied
 * across a whole file instead of one word) — so two different CSV texts
 * that happen to slugify to the same base still land as distinct words
 * (`-2`, `-3`, ...) instead of silently colliding.
 *
 * Every imported word is `enabled: true` — the CSV format
 * (`text,hint,difficulty`) has no `enabled` column.
 */
export async function importWordsCsv(
  db: Db,
  session: Session | null,
  categoryId: string,
  csvText: string,
): Promise<ImportWordsCsvResult> {
  const actor = requireRole(session, 'editor');
  const changesetId = await openDraftFor(db, actor);

  const categories = await effectiveCategories(db, changesetId);
  requireEffectiveCategory(categories, categoryId);

  const { rows, errors: parseErrors } = parseWordsCsv(csvText);

  const errorsByRow = new Map<number, string[]>();
  for (const error of parseErrors) {
    mergeRowError(errorsByRow, error.row, error.reason);
  }

  const existingWords: WordRow[] = await effectiveWords(db, changesetId, categoryId);
  const existingNormalizedTexts = new Set(existingWords.map((word) => normalizeWordText(word.text)));

  for (const row of rows) {
    if (existingNormalizedTexts.has(normalizeWordText(row.text))) {
      mergeRowError(errorsByRow, row.row, `duplicate text: "${row.text}" already exists in this category`);
    }
  }

  // Only attempt to assemble/validate full candidate rows (id derivation
  // etc.) once every row that reached this point is otherwise clean --
  // there's no point deriving ids for rows that are already doomed to be
  // discarded, and it keeps id derivation deterministic (never influenced
  // by rows this import will never actually write).
  const patches: PatchEntry[] = [];
  if (errorsByRow.size === 0) {
    const takenIds = existingWords.map((word) => word.id);

    for (const row of rows) {
      const id = deriveUniqueId(wordIdBase(categoryId, row.text), takenIds);
      takenIds.push(id);

      const difficulty = resolveDifficulty(row.text, row.difficulty);
      const candidate = {
        id,
        categoryId,
        text: row.text,
        hint: row.hint,
        difficulty,
        enabled: true,
      };

      const validated = wordSchema.safeParse(candidate);
      if (!validated.success) {
        mergeRowError(errorsByRow, row.row, describeSchemaIssues(validated.error));
        continue;
      }

      patches.push({ entity: 'word', entityId: id, patch: candidate });
    }
  }

  if (errorsByRow.size > 0) {
    return { errors: flattenRowErrors(errorsByRow) };
  }

  await upsertPatches(db, changesetId, patches);
  return { imported: patches.length, findings: await validateChangeset(db, changesetId) };
}
