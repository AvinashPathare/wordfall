import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { parseSnapshot } from '@wordfall/content-schema';
import type { Category, ContentSnapshot, Word } from '@wordfall/content-schema';
import { BUDGET_BYTES, checkBudget } from '@wordfall/tooling/payload-budget';
import type { categories, words } from '../../drizzle/schema';

/**
 * D2: the materializer (§3.5 / plan Task D2). Pure DB-row → published-payload
 * transform — no DB access, no clock, no network. `contentVersion` and
 * `publishedAt` are supplied by the caller (D3's publish/rollback flow owns
 * those); this module only shapes and validates rows the caller already
 * fetched. Because the output is run back through the exact `parseSnapshot`
 * clients use before it's ever returned, a publish can never ship a payload
 * a client would reject.
 */

export type CategoryRow = typeof categories.$inferSelect;
export type WordRow = typeof words.$inferSelect;

/**
 * Schema version stamped onto every materialized snapshot (approved §3.2
 * caps amendment). Clients accept any `1.x` major, so bumping the minor here
 * from `1.0` is backward compatible with already-shipped M1 clients.
 */
export const SCHEMA_VERSION = '1.1';

/**
 * Thrown by `materialize` when the constructed payload cannot be published:
 * either it fails the same `parseSnapshot` validation clients run
 * (`reason: 'schema'`), or its gzipped size busts the payload budget
 * (`reason: 'budget'`). D3's publish flow catches this to abort the
 * transaction — no `publishes` row is ever written for a rejected payload.
 */
export class MaterializeError extends Error {
  reason: 'schema' | 'budget';

  constructor(reason: 'schema' | 'budget', message: string) {
    super(message);
    this.name = 'MaterializeError';
    this.reason = reason;
  }
}

export interface MaterializeInput {
  categories: CategoryRow[];
  words: WordRow[];
  config: { maxWrong: number; minSupportedSchema: string; killSwitch: boolean };
  contentVersion: number;
  publishedAt: string;
}

export interface MaterializeOptions {
  /** Overrides `BUDGET_BYTES` for the gzipped-size gate (tests only). */
  budgetBytes?: number;
}

export interface MaterializeResult {
  snapshot: ContentSnapshot;
  body: string;
  sha256: string;
}

/**
 * Code-point string comparison (not `localeCompare`, whose collation is
 * locale/ICU-dependent) so canonical row ordering — and therefore the
 * materialized `body`/`sha256` — is identical across every machine and
 * Node build this runs on.
 */
function compareStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** DB row → payload shape: `sortOrder` becomes `order`; `slug` is CMS-internal and never leaves this boundary. */
function mapCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    emoji: row.emoji,
    color: row.color,
    order: row.sortOrder,
    enabled: row.enabled,
    locale: row.locale,
  };
}

/** DB row → payload shape: field names already match; this exists so the mapping is explicit and total. */
function mapWord(row: WordRow): Word {
  return {
    id: row.id,
    categoryId: row.categoryId,
    text: row.text,
    hint: row.hint,
    difficulty: row.difficulty,
    enabled: row.enabled,
  };
}

/**
 * Deterministically re-serializes `value` with every object's keys sorted
 * (recursively, `Object.keys(v).sort()`). Array element order is left
 * untouched — callers sort rows into canonical order before this runs.
 * Two logically-identical inputs (same rows, any row order) therefore
 * always produce byte-identical JSON, which is what makes `sha256` a stable
 * content fingerprint.
 */
function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value));
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }

  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      sorted[key] = sortKeysDeep(source[key]);
    }
    return sorted;
  }

  return value;
}

/**
 * Deterministically re-serializes an already-validated `ContentSnapshot` into
 * its canonical `body` text plus that body's `sha256` — the exact
 * serialization path `materialize` itself uses. Exported so D3's `rollbackTo`
 * can re-stamp a stored snapshot's `contentVersion`/`publishedAt` and produce
 * a self-consistent `body`/`sha256` pair without duplicating this logic (and
 * without byte-copying the prior version's stored body, whose embedded
 * `contentVersion` would then be wrong).
 */
export function serializeSnapshot(snapshot: ContentSnapshot): { body: string; sha256: string } {
  const body = stableStringify(snapshot);
  const sha256 = createHash('sha256').update(body).digest('hex');
  return { body, sha256 };
}

/**
 * Turns fetched category/word rows plus publish metadata into a validated,
 * deterministically-serialized `ContentSnapshot`. Categories sort by
 * `(sortOrder, id)`; words sort by `(categoryId, id)` — canonical orders
 * chosen so identical logical content always yields identical `body`/`sha256`
 * regardless of the order rows were fetched in. The `id` tie-break on
 * categories matters because `sortOrder` is not unique: two categories can
 * share a `sortOrder` (nothing in the schema forbids it), and without a
 * deterministic tie-break the materialized body/sha would depend on
 * whatever order the DB happened to return duplicate-`sortOrder` rows in.
 * Disabled rows are included (clients filter; the payload is the source of
 * truth).
 *
 * Throws `MaterializeError('schema')` if the constructed payload fails
 * `parseSnapshot`, or `MaterializeError('budget')` if its gzipped size
 * exceeds `opts.budgetBytes` (default `BUDGET_BYTES`, 100 KB).
 */
export function materialize(input: MaterializeInput, opts: MaterializeOptions = {}): MaterializeResult {
  const sortedCategories = [...input.categories].sort(
    (a, b) => a.sortOrder - b.sortOrder || compareStrings(a.id, b.id),
  );
  const sortedWords = [...input.words].sort(
    (a, b) => compareStrings(a.categoryId, b.categoryId) || compareStrings(a.id, b.id),
  );

  const payload = {
    schemaVersion: SCHEMA_VERSION,
    contentVersion: input.contentVersion,
    publishedAt: input.publishedAt,
    config: input.config,
    categories: sortedCategories.map(mapCategory),
    words: sortedWords.map(mapWord),
  };

  const snapshot = parseSnapshot(payload);
  if (!snapshot) {
    throw new MaterializeError('schema', 'Materialized payload failed parseSnapshot validation.');
  }

  const { body, sha256 } = serializeSnapshot(snapshot);
  const bytesGzipped = gzipSync(Buffer.from(body)).length;
  const budget = checkBudget(bytesGzipped, opts.budgetBytes ?? BUDGET_BYTES);

  if (!budget.ok) {
    throw new MaterializeError(
      'budget',
      `Materialized payload is ${budget.kb.toFixed(2)} KB gzipped, over the ${budget.limitKb.toFixed(2)} KB budget.`,
    );
  }

  return { snapshot, body, sha256 };
}
