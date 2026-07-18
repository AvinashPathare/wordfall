/**
 * Shared by category/word CRUD (`server/actions/categories.ts`,
 * `server/actions/words.ts`): derives a URL/id-safe slug from free text, and
 * makes an already-slugified base unique against a set of already-taken ids
 * by suffixing `-2`, `-3`, ... Extracted from E2's category id derivation
 * (originally private to `categories.ts`) once E3's word ids needed the
 * identical uniqueness scheme — "category id + slugified text", unique
 * against the effective view (see `words.ts`'s `wordIdBase`) — rather than
 * re-deriving/duplicating it.
 */

/** Lowercases, hyphenates, and truncates free text into an id-safe slug. May return `''` for input with no alphanumeric characters — callers supply their own fallback (`categories.ts` falls back to `'category'`, `words.ts` to `'word'`). */
export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

/**
 * Suffixes `-2`, `-3`, ... onto `base` until it doesn't collide with any id
 * in `existingIds` — the uniqueness scheme both `createCategory` and
 * `createWord` use against their respective effective views. `base` is
 * assumed already well-formed (e.g. via `slugify`, possibly composed further
 * — `words.ts` prefixes it with the target category's id).
 */
export function deriveUniqueId(base: string, existingIds: readonly string[]): string {
  const taken = new Set(existingIds);
  if (!taken.has(base)) {
    return base;
  }
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}
