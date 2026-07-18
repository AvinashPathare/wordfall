import { eq } from 'drizzle-orm';
import { DataSet, RegExpMatcher, englishDataset, englishRecommendedTransformers, parseRawPattern } from 'obscenity';
import { categorySchema, wordSchema } from '@wordfall/content-schema';
import { contrastRatio, tokens } from '@wordfall/design-tokens';
import { auditLog } from '../../drizzle/schema';
import { MIN_CONTRAST_RATIO } from '../lib/contrast-rule';
import { normalizeWordText } from './csv-import';
import { effectiveCategories, effectiveWords } from './changesets';
import type { Db } from './db';
import { HttpError, requireRole } from './guards';
import type { CategoryRow, WordRow } from './materialize';
import { CUSTOM_PROFANITY_TERMS } from './profanity-list';
import type { Session } from './session';

/**
 * E5: the publish-blocking validation gates (plan Task E5 interfaces). Reads
 * the POST-PATCH overlay (`effectiveCategories`/`effectiveWords`, E2/E3's
 * "what would actually publish" view) and reports every problem it finds as
 * a `Finding` — never throws for a content problem, never writes anything.
 * `publishChangeset` (D3) does not call this yet (see that module's
 * docstring: "the fuller E5 `validateChangeset` gate slots in front of this
 * later") — wiring THIS into the publish/status-flow gate is E6's job. For
 * now this is: (a) a library other server actions call to surface findings
 * inline (`actions/categories.ts`, `actions/words.ts`, `actions/import.ts`),
 * and (b) the thing E6's publish gate will call.
 */

export type FindingEntity = 'category' | 'word';
export type FindingRule = 'schema' | 'duplicate' | 'profanity' | 'empty-hint' | 'pack-small' | 'pack-tiny' | 'contrast';
export type FindingSeverity = 'block' | 'warn';

export interface Finding {
  entity: FindingEntity;
  entityId: string;
  field: string;
  rule: FindingRule;
  message: string;
  severity: FindingSeverity;
}

const PACK_TINY_MAX_ENABLED = 5;
const PACK_SMALL_MAX_ENABLED = 10;

/**
 * The `obscenity` matcher this module checks word text/hint/category name
 * against: the recommended English preset (`englishDataset` +
 * `englishRecommendedTransformers`, per plan Task E5's ground truth) extended
 * with `profanity-list.ts`'s custom terms via `DataSet.addPhrase` +
 * `parseRawPattern` (not the `pattern` template tag, since these terms are
 * plain runtime strings, not literals known at the call site). Built once at
 * module load — the dataset never changes at runtime, so there is no reason
 * to reconstruct it per `validateChangeset` call.
 */
function buildProfanityMatcher(): RegExpMatcher {
  const dataset = new DataSet<{ originalWord: string }>().addAll(englishDataset);
  for (const term of CUSTOM_PROFANITY_TERMS) {
    dataset.addPhrase((phrase) => phrase.setMetadata({ originalWord: term }).addPattern(parseRawPattern(term)));
  }
  return new RegExpMatcher({ ...dataset.build(), ...englishRecommendedTransformers });
}

const profanityMatcher = buildProfanityMatcher();

function matchesProfanity(text: string): boolean {
  return text.trim().length > 0 && profanityMatcher.hasMatch(text);
}

/**
 * `changeset_items`/`categories`/`words` carry field names that don't
 * exactly match `categorySchema`'s payload shape (`sortOrder` → `order`;
 * `slug` is CMS-internal and has no schema counterpart) — mirrors
 * `materialize.ts`'s own (unexported) `mapCategory`, reproduced here rather
 * than imported since that module doesn't export it and this workstream
 * doesn't touch `materialize.ts`.
 */
function categorySchemaCandidate(row: CategoryRow): unknown {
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

/**
 * Every zod issue on `row` becomes its own `block`-severity `schema`
 * `Finding` (never re-implementing `categorySchema`'s rules — the plan
 * Global Constraint this whole module exists to honor). Runs against EVERY
 * effective category, not just ones with a patch in this changeset: a live
 * row that predates a schema tightening would otherwise ship again on the
 * next publish with nobody ever having been shown it fails validation now.
 * (See this module's own docstring section on "why validate everything
 * effective" for the fuller reasoning, and `test/validate-changeset.test.ts`
 * for a live-row-only regression case alongside a patched one.)
 */
function schemaFindingsForCategory(category: CategoryRow): Finding[] {
  const parsed = categorySchema.safeParse(categorySchemaCandidate(category));
  if (parsed.success) {
    return [];
  }
  return parsed.error.issues.map((issue) => ({
    entity: 'category',
    entityId: category.id,
    field: String(issue.path[0] ?? 'form'),
    rule: 'schema',
    message: issue.message,
    severity: 'block',
  }));
}

/** Same shape as `schemaFindingsForCategory`, for `wordSchema` — `WordRow`'s field names already match `wordSchema`'s shape 1:1, so no candidate mapping is needed. */
function schemaFindingsForWord(word: WordRow): Finding[] {
  const parsed = wordSchema.safeParse(word);
  if (parsed.success) {
    return [];
  }
  return parsed.error.issues.map((issue) => ({
    entity: 'word',
    entityId: word.id,
    field: String(issue.path[0] ?? 'form'),
    rule: 'schema',
    message: issue.message,
    severity: 'block',
  }));
}

/**
 * Intra-category duplicates on `normalizeWordText` (trim/collapse-whitespace/
 * case-insensitive — the exact rule `csv-import.ts` already uses for the same
 * purpose; reused, not reimplemented, so the two duplicate-detection paths in
 * this codebase can never quietly diverge). BOTH members of a duplicate pair
 * (or every member of a larger group) get their own `block` finding — an
 * editor fixing only one of them should immediately see the other is still a
 * problem, rather than the finding disappearing after fixing just one side.
 */
function duplicateFindings(categoryWords: readonly WordRow[]): Finding[] {
  const groups = new Map<string, WordRow[]>();
  for (const word of categoryWords) {
    const key = normalizeWordText(word.text);
    const group = groups.get(key);
    if (group) {
      group.push(word);
    } else {
      groups.set(key, [word]);
    }
  }

  const findings: Finding[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) {
      continue;
    }
    for (const word of group) {
      findings.push({
        entity: 'word',
        entityId: word.id,
        field: 'text',
        rule: 'duplicate',
        message: `"${word.text}" duplicates another word in this category once normalized (trimmed/case-insensitive/collapsed whitespace).`,
        severity: 'block',
      });
    }
  }
  return findings;
}

/** `block` unless `entityId` has an active profanity override (`overriddenEntityIds`), in which case `warn` — the one rule severity ever downgrades for (plan Task E5 interfaces). */
function profanitySeverity(overriddenEntityIds: ReadonlySet<string>, entityId: string): FindingSeverity {
  return overriddenEntityIds.has(entityId) ? 'warn' : 'block';
}

function profanityFindingsForCategory(category: CategoryRow, overriddenEntityIds: ReadonlySet<string>): Finding[] {
  if (!matchesProfanity(category.name)) {
    return [];
  }
  return [
    {
      entity: 'category',
      entityId: category.id,
      field: 'name',
      rule: 'profanity',
      message: `Category name "${category.name}" matched the profanity filter.`,
      severity: profanitySeverity(overriddenEntityIds, category.id),
    },
  ];
}

/** Checks `word.text` AND `word.hint` independently (plan Task E5 ground truth) — a word can be flagged on either field, both, or neither. */
function profanityFindingsForWord(word: WordRow, overriddenEntityIds: ReadonlySet<string>): Finding[] {
  const findings: Finding[] = [];
  const severity = profanitySeverity(overriddenEntityIds, word.id);

  if (matchesProfanity(word.text)) {
    findings.push({
      entity: 'word',
      entityId: word.id,
      field: 'text',
      rule: 'profanity',
      message: `Word text "${word.text}" matched the profanity filter.`,
      severity,
    });
  }
  if (matchesProfanity(word.hint)) {
    findings.push({
      entity: 'word',
      entityId: word.id,
      field: 'hint',
      rule: 'profanity',
      message: `Hint for "${word.text}" matched the profanity filter.`,
      severity,
    });
  }
  return findings;
}

/** `warn` per effective ENABLED word with an empty (or whitespace-only) hint — a disabled word never ships to players, so its missing hint isn't worth an editor's attention. */
function emptyHintFindings(categoryWords: readonly WordRow[]): Finding[] {
  const findings: Finding[] = [];
  for (const word of categoryWords) {
    if (word.enabled && word.hint.trim().length === 0) {
      findings.push({
        entity: 'word',
        entityId: word.id,
        field: 'hint',
        rule: 'empty-hint',
        message: `"${word.text}" has no hint.`,
        severity: 'warn',
      });
    }
  }
  return findings;
}

/**
 * `pack-tiny` (block, <5 enabled words) / `pack-small` (warn, <10 enabled
 * words) — mutually exclusive per category (a category under 5 gets ONLY
 * `pack-tiny`, never both). Only evaluated for ENABLED categories: a
 * disabled category never ships as playable content (clients skip it even
 * though `materialize.ts` still includes the row), so its word count isn't a
 * publish blocker — an editor building out a not-yet-launched category
 * shouldn't be blocked by pack size before they've even enabled it.
 */
function packFindings(category: CategoryRow, categoryWords: readonly WordRow[]): Finding[] {
  if (!category.enabled) {
    return [];
  }

  const enabledCount = categoryWords.filter((word) => word.enabled).length;
  if (enabledCount < PACK_TINY_MAX_ENABLED) {
    return [
      {
        entity: 'category',
        entityId: category.id,
        field: 'words',
        rule: 'pack-tiny',
        message: `Only ${enabledCount} enabled word(s) — needs at least ${PACK_TINY_MAX_ENABLED} to publish.`,
        severity: 'block',
      },
    ];
  }
  if (enabledCount < PACK_SMALL_MAX_ENABLED) {
    return [
      {
        entity: 'category',
        entityId: category.id,
        field: 'words',
        rule: 'pack-small',
        message: `Only ${enabledCount} enabled word(s) — ${PACK_SMALL_MAX_ENABLED}+ is recommended.`,
        severity: 'warn',
      },
    ];
  }
  return [];
}

const HEX_6_RE = /^#[0-9A-Fa-f]{6}$/;

/**
 * `block` if `category.color` fails `contrastRatio(color, tokens.color.night)
 * >= MIN_CONTRAST_RATIO` — the same floor `actions/categories.ts`'s
 * `validateCategoryFields` already enforces at write time (imported from the
 * shared `lib/contrast-rule.ts`, never a re-declared literal). Evaluated for
 * EVERY effective category regardless of `enabled` (unlike the pack rules):
 * `materialize.ts` ships disabled categories' rows in the payload too ("
 * clients filter; the payload is the source of truth"), and
 * `validateCategoryFields` itself never exempted disabled categories from
 * this gate either, so this rule doesn't start doing so now.
 *
 * Guarded against a malformed `color` (already reported separately as a
 * `schema` finding, since `categorySchema.color` requires the same 6-digit
 * hex format `contrastRatio` does) — `contrastRatio` throws on anything else,
 * and this function must never let one bad field crash the whole validation
 * run for every other category.
 */
function contrastFindings(category: CategoryRow): Finding[] {
  if (!HEX_6_RE.test(category.color)) {
    return [];
  }
  const ratio = contrastRatio(category.color, tokens.color.night);
  if (ratio >= MIN_CONTRAST_RATIO) {
    return [];
  }
  return [
    {
      entity: 'category',
      entityId: category.id,
      field: 'color',
      rule: 'contrast',
      message: `Contrast with the CMS background is ${ratio.toFixed(2)}:1 — must be at least ${MIN_CONTRAST_RATIO}:1.`,
      severity: 'block',
    },
  ];
}

/** `changeset:<changesetId>:profanity-override:<entityId>` — see `overrideProfanity`'s docstring for why the composite key lives entirely inside `audit_log.entity` rather than a dedicated column/table. */
function overrideAuditEntityKey(changesetId: number, entityId: string): string {
  return `changeset:${changesetId}:profanity-override:${entityId}`;
}

/** Every `entityId` with an active profanity override for `changesetId`, per `overrideAuditEntityKey`'s encoding. */
async function overriddenEntityIds(db: Db, changesetId: number): Promise<Set<string>> {
  const rows = await db.select({ entity: auditLog.entity }).from(auditLog).where(eq(auditLog.action, 'profanity-override'));

  const prefix = overrideAuditEntityKey(changesetId, '');
  const ids = new Set<string>();
  for (const row of rows) {
    if (row.entity.startsWith(prefix)) {
      ids.add(row.entity.slice(prefix.length));
    }
  }
  return ids;
}

/**
 * Runs every publish-blocking gate against `changesetId`'s POST-PATCH overlay
 * (`effectiveCategories`/`effectiveWords`) and returns every `Finding` it
 * produces — `[]` means "nothing to report," not "safe to publish" on its
 * own (a `[]` result with zero categories, for instance, is a separate
 * concern E6's publish flow decides how to handle). Never throws for a
 * content problem; never writes anything (read-only, safe to call from a
 * page render as well as after a mutation).
 *
 * Iterates categories once, resolving each one's effective words via
 * `effectiveWords` (E3's per-category overlay) and running every word-scoped
 * gate (schema, duplicate, profanity, empty-hint) against that list before
 * the two category-scoped word-count gates (pack-small/pack-tiny) and the
 * two category-scoped field gates (schema, contrast, profanity-on-name).
 */
export async function validateChangeset(db: Db, changesetId: number): Promise<Finding[]> {
  const findings: Finding[] = [];

  const categories = await effectiveCategories(db, changesetId);
  const overridden = await overriddenEntityIds(db, changesetId);

  for (const category of categories) {
    const categoryWords = await effectiveWords(db, changesetId, category.id);

    findings.push(...schemaFindingsForCategory(category));
    findings.push(...profanityFindingsForCategory(category, overridden));
    findings.push(...contrastFindings(category));
    findings.push(...packFindings(category, categoryWords));

    findings.push(...duplicateFindings(categoryWords));
    for (const word of categoryWords) {
      findings.push(...schemaFindingsForWord(word));
      findings.push(...profanityFindingsForWord(word, overridden));
    }
    findings.push(...emptyHintFindings(categoryWords));
  }

  return findings;
}

export type OverrideProfanityResult = { ok: true } | { ok: false; fieldErrors: Record<string, string> };

function requireEffectiveEntity(categories: CategoryRow[], categoryWords: WordRow[][], entityId: string): void {
  const inCategories = categories.some((category) => category.id === entityId);
  const inWords = categoryWords.some((words) => words.some((word) => word.id === entityId));
  if (!inCategories && !inWords) {
    throw new HttpError(404, `No entity "${entityId}" in the effective view for this changeset.`);
  }
}

/**
 * Editor-guarded, audited override for a `profanity` finding on `entityId`
 * (a category or word id) within `changesetId`. Requires a non-empty (after
 * trimming) `reason` — an empty/whitespace-only reason is rejected as a
 * field error, nothing is written. On success, writes ONE `audit_log` row
 * (`action: 'profanity-override'`, `actor: session.email`, `after: {
 * entityId, reason }`) whose `entity` column encodes `changesetId` +
 * `entityId` as a composite key (`overrideAuditEntityKey`) — `audit_log` has
 * no `changesetId`/`entityId` columns of its own (see `drizzle/schema.ts`),
 * and adding them was out of scope for this task's file list, so the
 * override is "audit-anchored state" read back by `validateChangeset` via
 * `overriddenEntityIds`, a prefix match on that encoded `entity` string,
 * rather than a dedicated `profanity_overrides` table.
 *
 * IMPORTANT: the override is keyed to `entityId`, not to the flagged text
 * itself. If an editor later edits the word/category's text again (a new
 * patch, same `entityId`), the override still applies — `validateChangeset`
 * has no way to tell "still the same profane text" from "edited to
 * something else entirely" apart, and re-requiring a fresh override on every
 * edit would make the override pointless for an editor who's already
 * reviewed and accepted the content once. This is a deliberate trade
 * documented here (not a bug): an override is a statement about the entity
 * ("we've reviewed this one"), not a hash-pinned statement about one exact
 * string.
 */
export async function overrideProfanity(
  db: Db,
  session: Session | null,
  changesetId: number,
  entityId: string,
  reason: string,
): Promise<OverrideProfanityResult> {
  const actor = requireRole(session, 'editor');

  const trimmedReason = reason.trim();
  if (trimmedReason.length === 0) {
    return { ok: false, fieldErrors: { reason: 'A reason is required to override a profanity finding.' } };
  }

  const categories = await effectiveCategories(db, changesetId);
  const categoryWords = await Promise.all(categories.map((category) => effectiveWords(db, changesetId, category.id)));
  requireEffectiveEntity(categories, categoryWords, entityId);

  await db.insert(auditLog).values({
    actor: actor.email,
    action: 'profanity-override',
    entity: overrideAuditEntityKey(changesetId, entityId),
    after: { entityId, reason: trimmedReason },
  });

  return { ok: true };
}
