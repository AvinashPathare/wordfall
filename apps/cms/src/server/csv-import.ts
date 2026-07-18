import Papa from 'papaparse';
import { wordSchema } from '@wordfall/content-schema';
import type { Difficulty } from '../lib/suggest-difficulty';

/**
 * E4: the pure CSV → word-rows parser (plan Task E4 interfaces). No DB
 * access, no clock, no `suggestDifficulty` call — this module only turns raw
 * CSV text into `{ rows, errors }`. Everything DB-dependent (id derivation,
 * duplicate-against-the-category's-effective-words detection, difficulty
 * auto-suggestion, and the all-or-nothing patch write itself) is the
 * ACTION's job (`src/server/actions/import.ts`), which calls this function
 * first and only proceeds to write anything when `errors` comes back empty.
 *
 * Row numbering (frozen contract, consistent across this module, the
 * `words-with-2-bad-rows.csv` fixture, and the import report UI): every
 * `row` — on a `ParsedRow` AND on a `CsvRowError` — is the 1-based PHYSICAL
 * line number in the source file, counting the header line as row 1. The
 * first data row is therefore always row 2. This only lines up with
 * papaparse's own zero-based `data` array index (`index + 2`) because the
 * parser is called with `skipEmptyLines: true` and this module assumes the
 * input has no embedded blank lines before the last row of interest — a
 * blank line WOULD desync physical line numbers from this scheme, but
 * that's an accepted limitation for a hand-typed/exported CSV of a few
 * dozen words, not a case this workstream's fixtures or UI need to handle.
 *
 * Validation reuses the real `@wordfall/content-schema` `wordSchema` (never
 * a re-implementation of its charset/length/whitespace rules) via
 * `wordSchema.pick({ text: true, hint: true })` — the two fields a CSV row
 * can actually supply; `id`/`categoryId`/`enabled` don't exist yet at this
 * layer (id derivation needs the category's effective view, a DB read), and
 * `difficulty` is validated separately below since a CSV cell may
 * legitimately be empty (`''`, "auto") where `wordSchema` itself requires a
 * concrete enum value. The action layer re-validates the FULL assembled
 * candidate row (with a real id/categoryId/enabled/resolved-difficulty)
 * through `wordSchema` again once those fields exist — see that module's
 * docstring — so this pick-based check exists to catch charset/length/
 * whitespace problems as early and precisely (by CSV row) as possible, not
 * to be the only line of defense.
 */

const REQUIRED_HEADER = ['text', 'hint', 'difficulty'] as const;
const DIFFICULTY_VALUES: ReadonlySet<string> = new Set(['', 'easy', 'medium', 'hard']);

export interface ParsedRow {
  /** 1-based physical line number, header counted as row 1 (see module docstring). */
  row: number;
  text: string;
  hint: string;
  /** `''` means "auto" — left unresolved here; the action fills it via `suggestDifficulty` only when still empty at import time, exactly like `words.ts`'s `WordFormInput.difficulty`. */
  difficulty: Difficulty | '';
}

export interface CsvRowError {
  /** Same 1-based physical-row numbering as `ParsedRow.row` (see module docstring) — row 1 is reserved for whole-file errors (e.g. a missing/wrong header). */
  row: number;
  reason: string;
}

export interface ParseWordsCsvResult {
  /** Every data row the CSV contained, valid or not — a row with no matching entry in `errors` is fully valid on its own terms (charset/length/whitespace, difficulty value, in-file duplicates). */
  rows: ParsedRow[];
  errors: CsvRowError[];
}

/** `text` normalized for duplicate comparison: trimmed, lowercased, internal whitespace runs collapsed to one space — "case/whitespace-insensitive" (plan Task E4). Exported so `actions/import.ts` compares CSV rows against the category's effective words with the identical rule. */
export function normalizeWordText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

// A minimal structural type for a failed `safeParse().error`, deliberately
// NOT `import type { z } from 'zod'`'s `ZodError` — `zod` isn't a direct
// dependency of this app under pnpm's strict linking (only
// `@wordfall/content-schema`'s own `node_modules` resolves it), so that
// import would fail resolution even though it's type-only. `words.ts`/
// `categories.ts` sidestep the same problem by deriving their failure type
// off `ReturnType<typeof someSchema.safeParse>`, which only works for ONE
// schema's shape; this module needs the identical formatting for TWO
// different schemas' failures (`rowTextHintSchema` below, and
// `actions/import.ts`'s full assembled-row `wordSchema` check), so a bare
// structural shape — every zod version's `ZodError` satisfies it — covers
// both without re-deriving a matching type per call site.
interface SchemaIssue {
  path: readonly PropertyKey[];
  message: string;
}
interface SchemaFailure {
  issues: readonly SchemaIssue[];
}

/** `field: message` per zod issue, joined `; ` — the same shape `words.ts`'s `fieldErrorsFrom` extracts per-field, just flattened into one reason string since a CSV row error is a single line in the report table, not a per-field form. Exported so `actions/import.ts`'s full-assembled-row re-validation formats its own zod issues identically. */
export function describeSchemaIssues(error: SchemaFailure): string {
  return error.issues.map((issue) => `${String(issue.path[0] ?? 'value')}: ${issue.message}`).join('; ');
}

const rowTextHintSchema = wordSchema.pick({ text: true, hint: true });

function headerMatches(fields: string[] | undefined): boolean {
  if (!fields || fields.length !== REQUIRED_HEADER.length) {
    return false;
  }
  return REQUIRED_HEADER.every((name, index) => fields[index] === name);
}

/**
 * Parses `csvText` into `{ rows, errors }`. A missing/malformed/wrong header
 * short-circuits to `{ rows: [], errors: [{ row: 1, reason: ... }] }` —
 * there's no reliable per-row data to report without a recognized header.
 * Otherwise every data row is parsed into a `ParsedRow`, validated for
 * charset/length/whitespace (`text`/`hint` via `wordSchema`) and a
 * recognized `difficulty` cell, and checked for a normalized-text duplicate
 * against every EARLIER row in the same file (the second and any later
 * occurrence is flagged, not the first). Never throws.
 */
export function parseWordsCsv(csvText: string): ParseWordsCsvResult {
  const parsed = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
  });

  if (!headerMatches(parsed.meta.fields)) {
    return {
      rows: [],
      errors: [{ row: 1, reason: `header row must be exactly "${REQUIRED_HEADER.join(',')}"` }],
    };
  }

  const rows: ParsedRow[] = [];
  const reasonsByRow = new Map<number, string[]>();
  const firstSeenAtNormalized = new Map<string, number>();

  const addReason = (row: number, reason: string): void => {
    const existing = reasonsByRow.get(row);
    if (existing) {
      existing.push(reason);
    } else {
      reasonsByRow.set(row, [reason]);
    }
  };

  parsed.data.forEach((record, index) => {
    const physicalRow = index + 2; // header is row 1 (module docstring).
    const text = String(record.text ?? '');
    const hint = String(record.hint ?? '');
    const difficultyRaw = String(record.difficulty ?? '').trim();

    const schemaResult = rowTextHintSchema.safeParse({ text, hint });
    if (!schemaResult.success) {
      addReason(physicalRow, describeSchemaIssues(schemaResult.error));
    }

    if (!DIFFICULTY_VALUES.has(difficultyRaw)) {
      addReason(physicalRow, `difficulty must be one of empty, easy, medium, hard (got "${difficultyRaw}")`);
    }

    const normalized = normalizeWordText(text);
    const firstRow = firstSeenAtNormalized.get(normalized);
    if (firstRow !== undefined) {
      addReason(physicalRow, `duplicate text (same as row ${firstRow})`);
    } else {
      firstSeenAtNormalized.set(normalized, physicalRow);
    }

    rows.push({
      row: physicalRow,
      text,
      hint,
      difficulty: DIFFICULTY_VALUES.has(difficultyRaw) ? (difficultyRaw as Difficulty | '') : '',
    });
  });

  const errors: CsvRowError[] = [...reasonsByRow.entries()]
    .sort(([a], [b]) => a - b)
    .map(([row, reasons]) => ({ row, reason: reasons.join('; ') }));

  return { rows, errors };
}
