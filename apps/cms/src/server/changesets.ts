import { and, asc, eq } from 'drizzle-orm';
import { categories, changesetItems, changesets } from '../../drizzle/schema';
import type { Db } from './db';
import type { CategoryRow } from './materialize';
import type { Session } from './session';

/**
 * E2: the changeset-patch overlay API (plan Task E2 interfaces — "the
 * editor's working view"). Every later editor task (E3-E6) builds on this
 * module rather than re-deriving its own read/write path over
 * `changeset_items`, so its four exports are a frozen contract:
 * `openDraftFor`/`upsertPatch` are the only way editor CRUD ever writes,
 * `listPatches`/`effectiveCategories` are the only way it ever reads back a
 * merged view. Nothing here ever touches the live `categories`/`words`
 * tables except to READ them for the overlay — writing those tables is
 * exclusively `publishChangeset` (patch application, E6) and the canary/seed
 * scripts (plan Global Constraint: "Tables = last-published state ONLY").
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
 * Upserts `patch` as the ONE `changeset_items` row for
 * (`changesetId`, `entity`, `entityId`) — a second write for the same triple
 * REPLACES the first rather than appending a second row. `changeset_items`
 * has no unique DB constraint on that triple (see `drizzle/schema.ts`);
 * enforced here instead via delete-then-insert inside one transaction,
 * chosen over adding a migration for a unique index — this is the only
 * writer of `changeset_items` in this workstream (E3-E6 all call through
 * this same function), so the invariant only needs to hold in one place,
 * and a DB-level constraint would buy nothing extra that isn't already
 * proven by `test/changesets.test.ts`'s replace-on-write coverage.
 */
export async function upsertPatch(
  db: Db,
  changesetId: number,
  entity: ChangesetEntity,
  entityId: string,
  patch: Patch,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .delete(changesetItems)
      .where(
        and(
          eq(changesetItems.changesetId, changesetId),
          eq(changesetItems.entity, entity),
          eq(changesetItems.entityId, entityId),
        ),
      );
    await tx.insert(changesetItems).values({ changesetId, entity, entityId, patch });
  });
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
 */
export async function effectiveCategories(db: Db, changesetId: number): Promise<CategoryRow[]> {
  const [liveRows, patchRows] = await Promise.all([
    db.select().from(categories),
    db
      .select()
      .from(changesetItems)
      .where(and(eq(changesetItems.changesetId, changesetId), eq(changesetItems.entity, 'category'))),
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
