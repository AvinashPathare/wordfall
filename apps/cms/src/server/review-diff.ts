import type { ChangesetEntity, ChangesetItemRow, Patch } from './changesets';
import type { CategoryRow, WordRow } from './materialize';

/**
 * E6: pure patch-vs-live-row diffing for the review screen's field-level
 * diff view (plan Task E6: "per-entity field-level diff (patch vs live row:
 * new/changed/deleted; per-field old→new)"). No DB access of its own — takes
 * already-fetched `listPatches`/live-table rows (the review page's own
 * reads) and returns a plain, presentation-ready structure. Deliberately
 * separate from `changesets.ts`'s `effectiveCategories`/`effectiveWords`
 * (that module's exports are a frozen E2 contract producing the POST-PATCH
 * MERGED view — exactly one row per entity, with no memory of what changed);
 * this module needs the OPPOSITE shape, one entry per PATCH with the
 * before/after pair still visible, which `effectiveCategories`/`effectiveWords`
 * throw away by design.
 */

export type ChangeKind = 'new' | 'changed' | 'deleted';

export interface FieldDiff {
  field: string;
  before: unknown;
  after: unknown;
}

export interface EntityDiff {
  entity: ChangesetEntity;
  entityId: string;
  kind: ChangeKind;
  /**
   * `kind: 'new'` — every field in the patch (`before: undefined`).
   * `kind: 'deleted'` — every field on the live row (`after: undefined`).
   * `kind: 'changed'` — only the fields whose value actually differs between
   * the live row and the patch (patches are always full row state, so a
   * field absent from this list was re-submitted unchanged, not omitted).
   */
  fields: FieldDiff[];
}

function isDeletePatch(patch: Patch): boolean {
  return patch.deleted === true;
}

function toRowMap<T extends { id: string }>(rows: readonly T[]): Map<string, T> {
  return new Map(rows.map((row) => [row.id, row]));
}

/** Every field present on `before` and/or `after`, paired up — `undefined` on whichever side lacks that key. */
function fieldDiffs(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined,
): FieldDiff[] {
  const fieldNames = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const diffs: FieldDiff[] = [];
  for (const field of fieldNames) {
    const beforeValue = before?.[field];
    const afterValue = after?.[field];
    if (before !== undefined && after !== undefined && beforeValue === afterValue) {
      continue; // 'changed' kind: only fields that actually differ.
    }
    diffs.push({ field, before: beforeValue, after: afterValue });
  }
  return diffs;
}

/**
 * Builds one `EntityDiff` per `changeset_items` row in `patches` (oldest
 * first, same order `listPatches` returns) against `liveCategories`/
 * `liveWords` — the live tables' CURRENT state, not any changeset's
 * overlay. A patch whose `entityId` has no matching live row is `'new'`; one
 * whose live row it overrides is `'changed'` (only if at least one field
 * differs — a patch that re-submits a live row byte-for-byte identical
 * produces no entry, since there is nothing to show); a `{"deleted":true}`
 * patch for an entity that has no live row (created and deleted within the
 * same, never-published draft) also produces no entry — there is no "before"
 * to show and nothing was ever live to delete.
 */
export function diffChangeset(
  patches: readonly ChangesetItemRow[],
  liveCategories: readonly CategoryRow[],
  liveWords: readonly WordRow[],
): EntityDiff[] {
  const liveCategoryMap = toRowMap(liveCategories);
  const liveWordMap = toRowMap(liveWords);

  const diffs: EntityDiff[] = [];
  for (const item of patches) {
    const liveRow =
      item.entity === 'category' ? liveCategoryMap.get(item.entityId) : liveWordMap.get(item.entityId);
    const liveRecord = liveRow as unknown as Record<string, unknown> | undefined;

    if (isDeletePatch(item.patch)) {
      if (!liveRecord) continue;
      diffs.push({
        entity: item.entity,
        entityId: item.entityId,
        kind: 'deleted',
        fields: fieldDiffs(liveRecord, undefined),
      });
      continue;
    }

    const patchRecord = item.patch as Record<string, unknown>;
    if (!liveRecord) {
      diffs.push({
        entity: item.entity,
        entityId: item.entityId,
        kind: 'new',
        fields: fieldDiffs(undefined, patchRecord),
      });
      continue;
    }

    const fields = fieldDiffs(liveRecord, patchRecord);
    if (fields.length === 0) continue;
    diffs.push({ entity: item.entity, entityId: item.entityId, kind: 'changed', fields });
  }
  return diffs;
}
