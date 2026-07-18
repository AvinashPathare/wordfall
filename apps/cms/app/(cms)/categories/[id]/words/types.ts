import type { WordRow } from '../../../../../src/server/materialize';

/**
 * A row's draft status relative to the live `words` table: `'new'` has no
 * live row at all (a create patch), `'edited'` has a live row a patch
 * overrides, `'unchanged'` has no patch in this changeset. Deleted rows
 * never appear here — `effectiveWords` hides them (see
 * `src/server/changesets.ts`) — they're surfaced separately as
 * `pendingDeletions` (plain `WordRow`s). Mirrors `categories/types.ts`'s
 * `CategoryDraftStatus`/`CategoryViewRow`.
 */
export type WordDraftStatus = 'new' | 'edited' | 'unchanged';

export interface WordViewRow extends WordRow {
  status: WordDraftStatus;
}
