import { categorySchema } from '@wordfall/content-schema';
import { contrastRatio, tokens } from '@wordfall/design-tokens';
import type { Db } from '../db';
import { HttpError, requireRole } from '../guards';
import { effectiveCategories, openDraftFor, upsertPatch, upsertPatches } from '../changesets';
import type { Patch, PatchEntry } from '../changesets';
import { MIN_CONTRAST_RATIO } from '../../lib/contrast-rule';
import { deriveUniqueId, slugify } from '../../lib/id';
import type { CategoryRow } from '../materialize';
import type { Session } from '../session';
import { validateChangeset } from '../validate-changeset';
import type { Finding } from '../validate-changeset';

/**
 * E2: category CRUD core — every mutation here writes a `changeset_items`
 * patch, never `categories` itself (plan Global Constraint: "Tables =
 * last-published state ONLY"). All five entry points
 * (create/update/delete/toggle/reorder) are `requireRole(session, 'editor')`-
 * guarded; since `editor` is the lowest rank (`guards.ts`'s `ROLE_RANK`),
 * that guard only ever rejects a `null` session (401) — every authenticated
 * CMS role can edit categories, there is no 403 case for this gate. Mirrors
 * `actions/profiles.ts`'s shape: plain, injectable-`db`/`Session`-taking
 * functions — the DI seam `test/category-actions.test.ts` exercises against
 * real PGlite.
 *
 * Deliberately contains NO `'use server'` directive anywhere: the real
 * Server Action wrappers that resolve the request's session/db and bind to
 * `app/(cms)/categories`'s forms/client components live in the sibling
 * `category-server-actions.ts` (file-level `'use server'`) instead — a
 * Client Component that imports a `'use server'` function directly (as
 * `useActionState`/an RPC-style call both require here) pulls in that
 * function's WHOLE source file, and this one imports `getDefaultDb`
 * (`postgres`, `net`/`tls`/`perf_hooks`) which can't exist in a browser
 * bundle. Keeping those imports in a file nothing client-side ever touches
 * is what makes the split necessary, not just tidy.
 */

export { MIN_CONTRAST_RATIO };

export interface CategoryFormInput {
  name: string;
  emoji: string;
  color: string;
  enabled: boolean;
}

/**
 * `findings`: E5's `validateChangeset` result for the WHOLE changeset,
 * re-run after this mutation's patch write lands — OPTIONAL and purely
 * additive to this result shape (E2's original `{ ok: true }`/`{ ok: false;
 * fieldErrors }` union is unchanged: `useActionState`'s pre-submission
 * initial state, e.g. `category-form.tsx`'s `{ ok: true }` literal, never
 * had findings and shouldn't need to fake an empty array just to satisfy the
 * type). Every REAL mutation return (see `writeCategoryPatch`/
 * `reorderCategories` below) always populates it. Server Action wrappers
 * (`category-server-actions.ts`) pass this straight through to the client so
 * a save can surface pack-size/profanity/contrast/etc. warnings inline
 * without a second round-trip; the full findings panel UI is E6's job (plan
 * Task E5 wiring note: "keep UI work light, E6 builds the full panel").
 */
export type CategoryActionResult =
  | { ok: true; findings?: Finding[] }
  | { ok: false; fieldErrors: Record<string, string> };

type CategorySchemaParseResult = ReturnType<typeof categorySchema.safeParse>;
type CategorySchemaFailure = Extract<CategorySchemaParseResult, { success: false }>;

/** First issue per field (zod may report several per field; the form only has room to show one). Issues with no path (rare) fall under `'form'`. */
function fieldErrorsFrom(error: CategorySchemaFailure['error']): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? 'form');
    if (!(field in fieldErrors)) {
      fieldErrors[field] = issue.message;
    }
  }
  return fieldErrors;
}

/** Derives a category id from `name` (lowercase, hyphens; `'category'` if the slug would otherwise be empty) — the `deriveUniqueId` base, before uniqueness suffixing. */
function categoryIdBase(name: string): string {
  const slug = slugify(name);
  return slug.length > 0 ? slug : 'category';
}

/** The full desired `categories` row state a patch upsert carries — same field names as the Drizzle row (plan Global Constraint: patch = full desired row state). */
interface CategoryFields {
  id: string;
  name: string;
  emoji: string;
  color: string;
  sortOrder: number;
  enabled: boolean;
  locale: string;
}

/**
 * Validates `fields` two ways, both server-side (never trusting the client
 * form's own live contrast meter): shape/charset via the actual
 * `categorySchema` (field names correspond: `sortOrder` → `order`, `slug` is
 * CMS-internal and has no schema counterpart), then the WCAG contrast rule
 * schema validation can't express (`categorySchema` only checks hex format).
 */
function validateCategoryFields(fields: CategoryFields): { ok: true } | { ok: false; fieldErrors: Record<string, string> } {
  const parsed = categorySchema.safeParse({
    id: fields.id,
    name: fields.name,
    emoji: fields.emoji,
    color: fields.color,
    order: fields.sortOrder,
    enabled: fields.enabled,
    locale: fields.locale,
  });
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const ratio = contrastRatio(fields.color, tokens.color.night);
  if (ratio < MIN_CONTRAST_RATIO) {
    return {
      ok: false,
      fieldErrors: {
        color: `Contrast with the CMS background is ${ratio.toFixed(2)}:1 — must be at least ${MIN_CONTRAST_RATIO}:1.`,
      },
    };
  }

  return { ok: true };
}

/** The jsonb `changeset_items.patch` shape for `fields` — same field names as the Drizzle `categories` row, `slug` mirroring `id`. */
function patchFromFields(fields: CategoryFields): Patch {
  return {
    id: fields.id,
    name: fields.name,
    slug: fields.id,
    emoji: fields.emoji,
    color: fields.color,
    sortOrder: fields.sortOrder,
    enabled: fields.enabled,
    locale: fields.locale,
  };
}

async function writeCategoryPatch(db: Db, changesetId: number, fields: CategoryFields): Promise<CategoryActionResult> {
  const validation = validateCategoryFields(fields);
  if (!validation.ok) {
    return validation;
  }

  await upsertPatch(db, changesetId, 'category', fields.id, patchFromFields(fields));

  return { ok: true, findings: await validateChangeset(db, changesetId) };
}

function requireEffectiveCategory(effective: CategoryRow[], id: string): CategoryRow {
  const current = effective.find((category) => category.id === id);
  if (!current) {
    throw new HttpError(404, `No category "${id}" in the effective view.`);
  }
  return current;
}

/** Creates a new category as a `category` patch. Derives `id`/`slug` from `input.name` and appends it after every existing effective row's `sortOrder`. Locale is fixed to `'en'` — this CMS has no locale-selection UI yet. */
export async function createCategory(db: Db, session: Session | null, input: CategoryFormInput): Promise<CategoryActionResult> {
  const actor = requireRole(session, 'editor');
  const changesetId = await openDraftFor(db, actor);
  const effective = await effectiveCategories(db, changesetId);

  const id = deriveUniqueId(categoryIdBase(input.name), effective.map((category) => category.id));
  const sortOrder = effective.reduce((max, category) => Math.max(max, category.sortOrder), -1) + 1;

  return writeCategoryPatch(db, changesetId, {
    id,
    name: input.name,
    emoji: input.emoji,
    color: input.color,
    sortOrder,
    enabled: input.enabled,
    locale: 'en',
  });
}

/** Edits an existing category (by its effective-view id) as a patch — `id`/`slug`/`sortOrder`/`locale` carry over from the current effective row untouched; only the form's own fields (`name`/`emoji`/`color`/`enabled`) change. */
export async function updateCategory(
  db: Db,
  session: Session | null,
  input: CategoryFormInput & { id: string },
): Promise<CategoryActionResult> {
  const actor = requireRole(session, 'editor');
  const changesetId = await openDraftFor(db, actor);
  const effective = await effectiveCategories(db, changesetId);
  const current = requireEffectiveCategory(effective, input.id);

  return writeCategoryPatch(db, changesetId, {
    id: current.id,
    name: input.name,
    emoji: input.emoji,
    color: input.color,
    sortOrder: current.sortOrder,
    enabled: input.enabled,
    locale: current.locale,
  });
}

/** Marks a category deleted: writes `{"deleted":true}` for `id` — the live `categories` row is untouched, only hidden from the effective view (`effectiveCategories`) until this draft publishes. */
export async function deleteCategory(db: Db, session: Session | null, id: string): Promise<void> {
  const actor = requireRole(session, 'editor');
  const changesetId = await openDraftFor(db, actor);
  await upsertPatch(db, changesetId, 'category', id, { deleted: true });
}

/** Flips `enabled`, re-emitting every other field of the current effective row unchanged (patches are always full row state, never a partial diff). */
export async function toggleCategoryEnabled(
  db: Db,
  session: Session | null,
  id: string,
  enabled: boolean,
): Promise<CategoryActionResult> {
  const actor = requireRole(session, 'editor');
  const changesetId = await openDraftFor(db, actor);
  const effective = await effectiveCategories(db, changesetId);
  const current = requireEffectiveCategory(effective, id);

  return writeCategoryPatch(db, changesetId, {
    id: current.id,
    name: current.name,
    emoji: current.emoji,
    color: current.color,
    sortOrder: current.sortOrder,
    enabled,
    locale: current.locale,
  });
}

/**
 * Applies a drag-reorder: `orderedIds` is the FULL new top-to-bottom id
 * order. Writes a `sortOrder` patch (full row state, per the patches
 * invariant) only for rows whose position actually changed — a row whose
 * index in `orderedIds` already matches its current effective `sortOrder`
 * is left alone.
 *
 * Every affected row's patch is validated first, then all of them land via
 * ONE `upsertPatches` call — a single transaction (E2 review fix: this used
 * to call `writeCategoryPatch`/`upsertPatch` once per row, so a failure
 * partway through a multi-row reorder — e.g. the process crashing between
 * two writes — could leave some rows re-ordered and others not, a
 * genuinely-corrupt intermediate state persisted to `changeset_items`).
 */
export async function reorderCategories(
  db: Db,
  session: Session | null,
  orderedIds: readonly string[],
): Promise<CategoryActionResult> {
  const actor = requireRole(session, 'editor');
  const changesetId = await openDraftFor(db, actor);
  const effective = await effectiveCategories(db, changesetId);

  const entries: PatchEntry[] = [];
  for (const [index, id] of orderedIds.entries()) {
    const current = requireEffectiveCategory(effective, id);
    if (current.sortOrder === index) {
      continue;
    }

    const fields: CategoryFields = {
      id: current.id,
      name: current.name,
      emoji: current.emoji,
      color: current.color,
      sortOrder: index,
      enabled: current.enabled,
      locale: current.locale,
    };
    const validation = validateCategoryFields(fields);
    if (!validation.ok) {
      return validation;
    }
    entries.push({ entity: 'category', entityId: fields.id, patch: patchFromFields(fields) });
  }

  await upsertPatches(db, changesetId, entries);
  return { ok: true, findings: await validateChangeset(db, changesetId) };
}
