import { and, asc, eq } from 'drizzle-orm';
import { categories, changesetItems, changesets, words } from '../../drizzle/schema';
import type { Db } from './db';
import type { CategoryRow, WordRow } from './materialize';
import type { Session } from './session';

/**
 * E2: the changeset-patch overlay API (plan Task E2 interfaces — "the
 * editor's working view"). Every later editor task (E3-E6) builds on this
 * module rather than re-deriving its own read/write path over
 * `changeset_items`, so its exports are a frozen contract:
 * `openDraftFor`/`upsertPatch` (single-patch) / `upsertPatches` (multi-patch,
 * one transaction — added in E2 review for callers like `reorderCategories`
 * that must land several patches atomically) are the only way editor CRUD
 * ever writes, `listPatches`/`effectiveCategories`/`effectiveWords` (the
 * latter added in E3, same overlay semantics scoped to one category — see
 * its own docstring) are the only way it ever reads back a merged view.
 * Nothing here ever touches the live `categories`/`words` tables except to
 * READ them for the overlay — writing those tables is exclusively
 * `publishChangeset` (patch application, E6) and the canary/seed scripts
 * (plan Global Constraint: "Tables = last-published state ONLY").
 */

export type ChangesetEntity = 'category' | 'word';

/** A `changeset_items.patch` value: either a full desired row state (upsert) or a delete marker. Frozen shape (plan Global Constraint). */
export type Patch = Record<string, unknown>;

export interface ChangesetItemRow {
  id: number;
  changesetId: number;
  entity: ChangesetEntity;
  entityId: string;
  patch: Patch;
}

/** One `(entity, entityId, patch)` write, as taken by `upsertPatches`. */
export interface PatchEntry {
  entity: ChangesetEntity;
  entityId: string;
  patch: Patch;
}

/**
 * Finds `session.email`'s single open (`status: 'draft'`) changeset, WITHOUT
 * creating one — a read, safe to call from a page render (GET). Keys on
 * `session.email` (never `session.userId`, which is the Google `sub` for an
 * SSO session — see `session.ts`'s module docstring).
 */
export async function findOpenDraftFor(db: Db, session: Session): Promise<number | null> {
  const [existing] = await db
    .select({ id: changesets.id })
    .from(changesets)
    .where(and(eq(changesets.author, session.email), eq(changesets.status, 'draft')))
    .orderBy(asc(changesets.id))
    .limit(1);
  return existing?.id ?? null;
}

/**
 * Returns `session.email`'s single open (`status: 'draft'`) changeset id,
 * creating one lazily if none exists yet — "one open draft per author,
 * reused by author+status" (plan Task E2 interfaces). A second call for the
 * same author (with no status transition in between) always returns the
 * SAME id; an author whose only changeset has already moved past `draft`
 * (`in_review`/`published` — E6's status flow) gets a brand-new draft rather
 * than reusing that one, since a non-draft changeset is no longer "open" for
 * this author to keep patching.
 */
export async function openDraftFor(db: Db, session: Session): Promise<number> {
  const existing = await findOpenDraftFor(db, session);
  if (existing !== null) {
    return existing;
  }

  const [created] = await db.insert(changesets).values({ author: session.email, status: 'draft' }).returning();
  if (!created) throw new Error('openDraftFor: insert into changesets returned no row');
  return created.id;
}

/**
 * Upserts every entry in `entries` as ONE `changeset_items` row per
 * (`changesetId`, `entity`, `entityId`) — a write for a triple that already
 * has a row REPLACES its `patch` rather than appending a second row — all
 * inside a SINGLE transaction, so a multi-row write (e.g. `reorderCategories`
 * re-emitting several rows' `sortOrder`) either lands completely or not at
 * all; a failure partway through never leaves a partial reorder committed.
 *
 * Replace-on-write is enforced by a real DB constraint now, not just
 * application logic: `changeset_items_changeset_entity_entity_id_idx`
 * (migration 0003), a UNIQUE index on `(changeset_id, entity, entity_id)`,
 * backs an `onConflictDoUpdate` targeting it. (An earlier version of this
 * function did delete-then-insert inside a transaction with no backing
 * constraint — closed as an E2 review finding: two concurrent writes for the
 * same triple, e.g. a double-click racing the disabled-button commit or two
 * open tabs, could each delete-then-insert and leave duplicate rows behind,
 * with no deterministic "winner" since `effectiveCategories`'s patch read
 * had no stable order either — see that function's docstring for the other
 * half of the fix.) `onConflictDoUpdate` makes the single-statement upsert
 * itself atomic and race-safe at the database level, which a
 * delete-then-insert pair — even transactionally wrapped — is not: it
 * closes the specific gap where two transactions could each not find a
 * pre-existing row to delete, then both insert, violating an index that
 * didn't exist before this fix (now the second insert loses the race and
 * updates in place instead of erroring or duplicating).
 */
export async function upsertPatches(db: Db, changesetId: number, entries: readonly PatchEntry[]): Promise<void> {
  if (entries.length === 0) {
    return;
  }

  await db.transaction(async (tx) => {
    for (const entry of entries) {
      await tx
        .insert(changesetItems)
        .values({ changesetId, entity: entry.entity, entityId: entry.entityId, patch: entry.patch })
        .onConflictDoUpdate({
          target: [changesetItems.changesetId, changesetItems.entity, changesetItems.entityId],
          set: { patch: entry.patch },
        });
    }
  });
}

/** Single-patch convenience wrapper over `upsertPatches` — the shape every pre-E2-review caller (and E3-E6) already uses. */
export async function upsertPatch(
  db: Db,
  changesetId: number,
  entity: ChangesetEntity,
  entityId: string,
  patch: Patch,
): Promise<void> {
  await upsertPatches(db, changesetId, [{ entity, entityId, patch }]);
}

/** Every `changeset_items` row for `changesetId`, oldest first. */
export async function listPatches(db: Db, changesetId: number): Promise<ChangesetItemRow[]> {
  const rows = await db
    .select()
    .from(changesetItems)
    .where(eq(changesetItems.changesetId, changesetId))
    .orderBy(asc(changesetItems.id));
  return rows.map((row) => ({ ...row, entity: row.entity as ChangesetEntity, patch: row.patch as Patch }));
}

function isDeletePatch(patch: Patch): boolean {
  return patch.deleted === true;
}

/** Canonical category order (mirrors `materialize.ts`): `(sortOrder, id)`, code-point string comparison for `id` so it's stable across locales/machines. */
export function sortCategoryRows<T extends { sortOrder: number; id: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * The editor's working view of `categories`: live table rows with
 * `changesetId`'s patches overlaid on top — a create patch (an `entityId`
 * with no live row) appears, an edit patch overrides its live row's fields
 * entirely (patches are always full desired row state, never a partial
 * diff), and a `{"deleted":true}` patch removes its row from this view
 * entirely (the live row itself is untouched — only `publishChangeset`
 * ever writes `categories`). Sorted `(sortOrder, id)`, same as the published
 * payload, so the editor sees categories in the order they'll publish in.
 *
 * The patch query is explicitly `.orderBy(asc(changesetItems.id))` (matching
 * `listPatches`) — belt-and-braces determinism alongside the E2 review fix
 * to `upsertPatch`/`upsertPatches`: with the unique index now in place there
 * should never be more than one row per `(changesetId, entity, entityId)`
 * to begin with, but an unordered read is still a latent correctness bug
 * waiting to happen (Postgres makes no row-order guarantee without an
 * `ORDER BY`) — this makes "last write to `merged.set()` wins" deterministic
 * on its own terms too, not just reliant on the constraint upstream.
 */
export async function effectiveCategories(db: Db, changesetId: number): Promise<CategoryRow[]> {
  const [liveRows, patchRows] = await Promise.all([
    db.select().from(categories),
    db
      .select()
      .from(changesetItems)
      .where(and(eq(changesetItems.changesetId, changesetId), eq(changesetItems.entity, 'category')))
      .orderBy(asc(changesetItems.id)),
  ]);

  const merged = new Map<string, CategoryRow>();
  for (const row of liveRows) {
    merged.set(row.id, row);
  }

  for (const item of patchRows) {
    const patch = item.patch as Patch;
    if (isDeletePatch(patch)) {
      merged.delete(item.entityId);
    } else {
      merged.set(item.entityId, patch as unknown as CategoryRow);
    }
  }

  return sortCategoryRows([...merged.values()]);
}

/** Code-point string comparison, mirroring `materialize.ts`'s own (unexported) helper of the same name — kept local here rather than imported, since `materialize.ts` doesn't export it. */
function compareStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * E3: the editor's working view of `words`, scoped to one `categoryId` —
 * live rows for that category with `changesetId`'s word patches overlaid.
 * Same overlay semantics as `effectiveCategories` (a create patch with no
 * live row appears, an edit patch replaces its live row's fields entirely,
 * a `{"deleted":true}` patch removes it), plus one rule `effectiveCategories`
 * doesn't need: a non-delete patch whose OWN `categoryId` field doesn't
 * match the requested `categoryId` is excluded outright — and, if a live row
 * with that `entityId` existed in this category, removed from the view too
 * (a patch that reassigns a word to a different category is, from this
 * category's perspective, indistinguishable from a delete). This is what
 * makes cross-category isolation hold even though `changeset_items` has no
 * per-category partitioning of its own: `words.ts`'s `deriveUniqueId`
 * namespaces every word id by its owning category at creation time (so an
 * accidental id collision across categories shouldn't happen in practice),
 * but this check keeps `effectiveWords` correct on its own terms regardless.
 *
 * Sorted `(categoryId, id)`, matching `materialize.ts`'s canonical word
 * order (the `categoryId` component of that tie-break is moot here — every
 * returned row shares the requested `categoryId` — kept only for parity with
 * that module's sort key, since `words.ts`'s create/update flows read this
 * list back to decide id uniqueness and never assume an order beyond "by
 * id").
 */
export async function effectiveWords(db: Db, changesetId: number, categoryId: string): Promise<WordRow[]> {
  const [liveRows, patchRows] = await Promise.all([
    db.select().from(words).where(eq(words.categoryId, categoryId)),
    db
      .select()
      .from(changesetItems)
      .where(and(eq(changesetItems.changesetId, changesetId), eq(changesetItems.entity, 'word')))
      .orderBy(asc(changesetItems.id)),
  ]);

  const merged = new Map<string, WordRow>();
  for (const row of liveRows) {
    merged.set(row.id, row);
  }

  for (const item of patchRows) {
    const patch = item.patch as Patch;
    if (isDeletePatch(patch) || patch.categoryId !== categoryId) {
      merged.delete(item.entityId);
    } else {
      merged.set(item.entityId, patch as unknown as WordRow);
    }
  }

  return [...merged.values()].sort(
    (a, b) => compareStrings(a.categoryId, b.categoryId) || compareStrings(a.id, b.id),
  );
}
