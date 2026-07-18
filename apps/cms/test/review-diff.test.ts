import { describe, expect, it } from 'vitest';
import { diffChangeset } from '../src/server/review-diff';
import type { ChangesetItemRow } from '../src/server/changesets';
import type { CategoryRow, WordRow } from '../src/server/materialize';

/**
 * E6: `diffChangeset` — pure patch-vs-live-row diffing feeding the review
 * screen's field-level diff view. No DB involved: every input here is a
 * plain in-memory row, constructed directly rather than through
 * `listPatches`/a live table read.
 */

function categoryRow(overrides: Partial<CategoryRow> = {}): CategoryRow {
  return {
    id: 'animals',
    name: 'Animals',
    slug: 'animals',
    emoji: '🐶',
    color: '#A78BFA',
    sortOrder: 0,
    enabled: true,
    locale: 'en',
    ...overrides,
  };
}

function wordRow(overrides: Partial<WordRow> = {}): WordRow {
  return {
    id: 'animals-dog',
    categoryId: 'animals',
    text: 'DOG',
    hint: 'A loyal pet',
    difficulty: 'easy',
    enabled: true,
    ...overrides,
  };
}

function patchItem(
  id: number,
  entity: ChangesetItemRow['entity'],
  entityId: string,
  patch: ChangesetItemRow['patch'],
): ChangesetItemRow {
  return { id, changesetId: 1, entity, entityId, patch };
}

describe('diffChangeset', () => {
  it('a create patch (no live row) is "new", every patch field listed with before: undefined', () => {
    const patch = { id: 'movies', name: 'Movies', slug: 'movies', emoji: '🎬', color: '#A78BFA', sortOrder: 0, enabled: true, locale: 'en' };
    const diffs = diffChangeset([patchItem(1, 'category', 'movies', patch)], [], []);

    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toMatchObject({ entity: 'category', entityId: 'movies', kind: 'new' });
    expect(diffs[0]!.fields).toContainEqual({ field: 'name', before: undefined, after: 'Movies' });
    expect(diffs[0]!.fields).toContainEqual({ field: 'emoji', before: undefined, after: '🎬' });
    expect(diffs[0]!.fields).toHaveLength(Object.keys(patch).length);
  });

  it('an edit patch overriding a live row is "changed", listing ONLY the fields that actually differ', () => {
    const live = categoryRow({ name: 'Animals', emoji: '🐶' });
    const patch = { ...live, name: 'Wild Animals', emoji: '🐯' };
    const diffs = diffChangeset([patchItem(1, 'category', 'animals', patch)], [live], []);

    expect(diffs).toHaveLength(1);
    expect(diffs[0]!.kind).toBe('changed');
    expect(diffs[0]!.fields).toEqual(
      expect.arrayContaining([
        { field: 'name', before: 'Animals', after: 'Wild Animals' },
        { field: 'emoji', before: '🐶', after: '🐯' },
      ]),
    );
    // Unchanged fields (id/slug/color/sortOrder/enabled/locale) never appear.
    expect(diffs[0]!.fields).toHaveLength(2);
  });

  it('an edit patch identical to the live row produces no diff entry at all', () => {
    const live = categoryRow();
    const diffs = diffChangeset([patchItem(1, 'category', 'animals', { ...live })], [live], []);

    expect(diffs).toEqual([]);
  });

  it('a delete patch for a live row is "deleted", every live field listed with after: undefined', () => {
    const live = wordRow();
    const diffs = diffChangeset([patchItem(1, 'word', 'animals-dog', { deleted: true })], [], [live]);

    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toMatchObject({ entity: 'word', entityId: 'animals-dog', kind: 'deleted' });
    expect(diffs[0]!.fields).toContainEqual({ field: 'text', before: 'DOG', after: undefined });
    expect(diffs[0]!.fields).toHaveLength(Object.keys(live).length);
  });

  it('a delete patch for an entity with NO live row (created and deleted within the same draft) produces no entry', () => {
    const diffs = diffChangeset([patchItem(1, 'word', 'ghost', { deleted: true })], [], []);

    expect(diffs).toEqual([]);
  });

  it('handles a mix of new/changed/deleted categories and words together, preserving patch order', () => {
    const liveCategory = categoryRow({ id: 'animals', name: 'Animals' });
    const liveWordToDelete = wordRow({ id: 'animals-dog', text: 'DOG' });
    const patches: ChangesetItemRow[] = [
      patchItem(1, 'category', 'animals', { ...liveCategory, name: 'Renamed' }),
      patchItem(2, 'category', 'movies', {
        id: 'movies',
        name: 'Movies',
        slug: 'movies',
        emoji: '🎬',
        color: '#A78BFA',
        sortOrder: 1,
        enabled: true,
        locale: 'en',
      }),
      patchItem(3, 'word', 'animals-dog', { deleted: true }),
      patchItem(4, 'word', 'animals-cat', {
        id: 'animals-cat',
        categoryId: 'animals',
        text: 'CAT',
        hint: '',
        difficulty: 'easy',
        enabled: true,
      }),
    ];

    const diffs = diffChangeset(patches, [liveCategory], [liveWordToDelete]);

    expect(diffs.map((d) => ({ entity: d.entity, entityId: d.entityId, kind: d.kind }))).toEqual([
      { entity: 'category', entityId: 'animals', kind: 'changed' },
      { entity: 'category', entityId: 'movies', kind: 'new' },
      { entity: 'word', entityId: 'animals-dog', kind: 'deleted' },
      { entity: 'word', entityId: 'animals-cat', kind: 'new' },
    ]);
  });

  it('returns [] for no patches at all', () => {
    expect(diffChangeset([], [categoryRow()], [wordRow()])).toEqual([]);
  });
});
