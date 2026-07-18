import type { CategoryRow } from '../../../src/server/materialize';

/**
 * A row's draft status relative to the live `categories` table: `'new'` has
 * no live row at all (a create patch), `'edited'` has a live row a patch
 * overrides, `'unchanged'` has no patch in this changeset. Deleted rows
 * never appear here — `effectiveCategories` hides them (see
 * `src/server/changesets.ts`) — they're surfaced separately as
 * `pendingDeletions` (plain `CategoryRow`s, since a delete patch itself
 * carries no other field data).
 */
export type CategoryDraftStatus = 'new' | 'edited' | 'unchanged';

export interface CategoryViewRow extends CategoryRow {
  status: CategoryDraftStatus;
}
