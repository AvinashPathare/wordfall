import type { Category, ContentSnapshot, Word } from '@wordfall/content-schema';

/**
 * Enabled-only categories from `snapshot`, sorted by `order`, with any
 * category whose words are all disabled (or that has none) filtered out
 * (F-CAT-02/04). Shared by every `ContentRepository` implementation
 * (`SeedContentRepository`, `ApiContentRepository`) so this filtering rule
 * lives in exactly one place.
 */
export function selectEnabledCategories(snapshot: ContentSnapshot): Category[] {
  return snapshot.categories
    .filter((category) => category.enabled)
    .filter((category) => snapshot.words.some((word) => word.categoryId === category.id && word.enabled))
    .sort((a, b) => a.order - b.order);
}

/** Enabled-only words in `categoryId` from `snapshot`. */
export function selectEnabledWords(snapshot: ContentSnapshot, categoryId: string): Word[] {
  return snapshot.words.filter((word) => word.categoryId === categoryId && word.enabled);
}
