import { inArray } from 'drizzle-orm';
import { categories, words } from '../../drizzle/schema';
import { listPatches } from './changesets';
import type { Patch } from './changesets';
import type { Db } from './db';

/**
 * E6: patch application — the ONLY place `categories`/`words` are ever
 * written to reflect a changeset's `changeset_items` patches (plan Global
 * Constraint: "Tables = last-published state ONLY. Nothing but
 * `publishChangeset` (patch application) and the canary/seed scripts may
 * write `categories`/`words`."). Called from INSIDE `publishChangeset`'s
 * transaction (`publish.ts`'s `PublishDeps.applyPatches`), as the very first
 * step, before that transaction reads table state for materialize — so the
 * snapshot it publishes always reflects this changeset's patches, not the
 * pre-patch table state.
 *
 * `tx` is typed as `Db` rather than a bespoke transaction type: a drizzle
 * `PgTransaction` structurally extends `PgDatabase` (same base class both
 * `PgliteDatabase`/`PostgresJsDatabase` extend), so the object
 * `db.transaction(async (tx) => ...)` hands back already satisfies `Db`'s
 * shape — no separate `Tx` alias needed, and this function works identically
 * whether called with a real transaction handle or a bare `Db` (every test
 * below calls it directly against a `Db`, without wrapping it in its own
 * `db.transaction`, for exactly this reason).
 *
 * FK-order note (the one non-obvious piece of this function): `words.categoryId`
 * references `categories.id` with NO cascade (`drizzle/schema.ts`), and E2's
 * `deleteCategory` (frozen, out of this workstream's scope) writes only a
 * `{"deleted":true}` patch for the category itself — it does NOT also write
 * delete patches for that category's live words. Applying a category-delete
 * patch naively (delete the category row, leave its words alone) would
 * therefore violate the FK the moment any word still references it. Rather
 * than silently fixing `deleteCategory` (a different workstream's frozen
 * file — flagged in this task's report instead, per the brief), this
 * function treats "every live/patched word whose effective `categoryId` is a
 * category being deleted in THIS changeset" as an implicit delete: those
 * words are removed here too, whether or not they carry their own patch.
 * Combined with applying every upsert/delete in this order —
 *   1. upsert categories (so a brand-new category exists before any word
 *      that references it is upserted),
 *   2. delete words (explicit `{"deleted":true}` word patches, PLUS the
 *      orphan-guard words above),
 *   3. upsert surviving words,
 *   4. delete categories (now that nothing references them),
 * — no statement in this function can ever hit a FK violation, regardless of
 * what combination of creates/edits/deletes a single changeset contains.
 */

function isDeletePatch(patch: Patch): boolean {
  return patch.deleted === true;
}

function categoryValues(patch: Patch): typeof categories.$inferInsert {
  return patch as unknown as typeof categories.$inferInsert;
}

function wordValues(patch: Patch): typeof words.$inferInsert {
  return patch as unknown as typeof words.$inferInsert;
}

async function upsertCategoryRow(tx: Db, patch: Patch): Promise<void> {
  const row = categoryValues(patch);
  const { id, ...set } = row;
  await tx.insert(categories).values(row).onConflictDoUpdate({ target: categories.id, set });
}

async function upsertWordRow(tx: Db, patch: Patch): Promise<void> {
  const row = wordValues(patch);
  const { id, ...set } = row;
  await tx.insert(words).values(row).onConflictDoUpdate({ target: words.id, set });
}

/**
 * Applies every `changeset_items` patch for `changesetId` to the live
 * `categories`/`words` tables — upserting a create/edit patch's full row
 * state, deleting a `{"deleted":true}` patch's row, and leaving every row
 * with no patch in this changeset untouched. See this module's docstring for
 * the FK-safe ordering and the category-delete orphan guard.
 */
export async function applyChangesetPatches(tx: Db, changesetId: number): Promise<void> {
  const patches = await listPatches(tx, changesetId);

  const categoryPatches = new Map<string, Patch>();
  const wordPatches = new Map<string, Patch>();
  for (const item of patches) {
    if (item.entity === 'category') {
      categoryPatches.set(item.entityId, item.patch);
    } else {
      wordPatches.set(item.entityId, item.patch);
    }
  }

  const deletedCategoryIds = new Set(
    [...categoryPatches.entries()].filter(([, patch]) => isDeletePatch(patch)).map(([entityId]) => entityId),
  );

  // Orphan guard: any word — live OR carrying its own (non-delete) patch —
  // whose effective categoryId names a category being deleted in this same
  // changeset must be force-deleted, never upserted, regardless of whether
  // it has a patch of its own (see module docstring).
  const wordIdsToForceDelete = new Set<string>();
  if (deletedCategoryIds.size > 0) {
    for (const [entityId, patch] of wordPatches) {
      if (isDeletePatch(patch)) continue;
      const categoryId = (patch as { categoryId?: unknown }).categoryId;
      if (typeof categoryId === 'string' && deletedCategoryIds.has(categoryId)) {
        wordIdsToForceDelete.add(entityId);
      }
    }

    const liveWords = await tx
      .select({ id: words.id, categoryId: words.categoryId })
      .from(words)
      .where(inArray(words.categoryId, [...deletedCategoryIds]));
    for (const row of liveWords) {
      if (wordPatches.has(row.id)) continue; // already accounted for above (upsert-into-deleted-category or its own delete patch).
      wordIdsToForceDelete.add(row.id);
    }
  }

  // 1. Upsert categories first: a new category must exist before any word
  // that references it (step 3) is written.
  for (const [, patch] of categoryPatches) {
    if (isDeletePatch(patch)) continue;
    await upsertCategoryRow(tx, patch);
  }

  // 2. Delete words: explicit `{"deleted":true}` patches, plus the orphan
  // guard above — always before deleting their category (step 4).
  const wordIdsToDelete = new Set(wordIdsToForceDelete);
  for (const [entityId, patch] of wordPatches) {
    if (isDeletePatch(patch)) {
      wordIdsToDelete.add(entityId);
    }
  }
  if (wordIdsToDelete.size > 0) {
    await tx.delete(words).where(inArray(words.id, [...wordIdsToDelete]));
  }

  // 3. Upsert surviving words (never one force-deleted above — that would
  // re-insert a row FK-pointed at a category this same changeset deletes).
  for (const [entityId, patch] of wordPatches) {
    if (isDeletePatch(patch) || wordIdsToForceDelete.has(entityId)) continue;
    await upsertWordRow(tx, patch);
  }

  // 4. Delete categories last — every word that referenced one has already
  // been removed or re-pointed by step 2/3.
  if (deletedCategoryIds.size > 0) {
    await tx.delete(categories).where(inArray(categories.id, [...deletedCategoryIds]));
  }
}
