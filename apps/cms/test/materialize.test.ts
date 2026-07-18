import { createHash } from 'node:crypto';
import { parseSnapshot } from '@wordfall/content-schema';
import { describe, expect, it } from 'vitest';
import type { categories, words } from '../drizzle/schema';
import { MaterializeError, SCHEMA_VERSION, materialize } from '../src/server/materialize';
import type { MaterializeInput } from '../src/server/materialize';

type CategoryRow = typeof categories.$inferSelect;
type WordRow = typeof words.$inferSelect;

function makeCategoryRow(overrides: Partial<CategoryRow> = {}): CategoryRow {
  return {
    id: 'cat-a',
    name: 'Category A',
    slug: 'category-a',
    emoji: '🔤',
    color: '#123456',
    sortOrder: 0,
    enabled: true,
    locale: 'en',
    ...overrides,
  };
}

function makeWordRow(overrides: Partial<WordRow> = {}): WordRow {
  return {
    id: 'word-a',
    categoryId: 'cat-a',
    text: 'APPLE',
    hint: 'A fruit',
    difficulty: 'easy',
    enabled: true,
    ...overrides,
  };
}

function baseInput(overrides: Partial<MaterializeInput> = {}): MaterializeInput {
  return {
    categories: [makeCategoryRow()],
    words: [makeWordRow()],
    config: { maxWrong: 6, minSupportedSchema: '1.0', killSwitch: false },
    contentVersion: 1,
    publishedAt: '2026-07-18T10:00:00.000Z',
    ...overrides,
  };
}

/** Alphabetic-only 2-letter token (word text must match `[A-Za-z '-]`, no digits). */
function alphaToken(n: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return (letters[Math.floor(n / 26) % 26] ?? 'A') + (letters[n % 26] ?? 'A');
}

describe('materialize', () => {
  it('materializes rows into a snapshot that parseSnapshot accepts', () => {
    const result = materialize(baseInput());

    const reparsed = parseSnapshot(JSON.parse(result.body));
    expect(reparsed).not.toBeNull();
    expect(reparsed).toEqual(result.snapshot);
    expect(result.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result.sha256).toBe(createHash('sha256').update(result.body).digest('hex'));
  });

  it('includes disabled categories and words in the payload', () => {
    const input = baseInput({
      categories: [makeCategoryRow({ id: 'cat-a', enabled: false })],
      words: [makeWordRow({ id: 'word-a', categoryId: 'cat-a', enabled: false })],
    });

    const result = materialize(input);

    expect(result.snapshot.categories).toHaveLength(1);
    expect(result.snapshot.categories[0]?.enabled).toBe(false);
    expect(result.snapshot.words).toHaveLength(1);
    expect(result.snapshot.words[0]?.enabled).toBe(false);
  });

  it('is deterministic: same rows in different order → identical body and sha', () => {
    const categoryRows = [
      makeCategoryRow({ id: 'cat-a', sortOrder: 0, name: 'Category A' }),
      makeCategoryRow({ id: 'cat-b', sortOrder: 1, name: 'Category B' }),
      makeCategoryRow({ id: 'cat-c', sortOrder: 2, name: 'Category C' }),
    ];
    const wordRows = [
      makeWordRow({ id: 'word-a', categoryId: 'cat-a', text: 'APPLE' }),
      makeWordRow({ id: 'word-b', categoryId: 'cat-b', text: 'BANANA' }),
      makeWordRow({ id: 'word-c', categoryId: 'cat-c', text: 'CHERRY' }),
    ];
    // A genuine permutation, not a mirror-image reversal, so ordering by
    // index alone couldn't accidentally reproduce canonical order.
    const permutedCategories = [categoryRows[2]!, categoryRows[0]!, categoryRows[1]!];
    const permutedWords = [wordRows[1]!, wordRows[2]!, wordRows[0]!];

    const canonical = materialize(baseInput({ categories: categoryRows, words: wordRows }));
    const permuted = materialize(baseInput({ categories: permutedCategories, words: permutedWords }));

    expect(permuted.body).toBe(canonical.body);
    expect(permuted.sha256).toBe(canonical.sha256);
    expect(permuted.snapshot).toEqual(canonical.snapshot);
  });

  it('tie-breaks categories sharing a sortOrder by id (code-point), independent of input order', () => {
    // Two categories with an EQUAL sortOrder — sortOrder alone can't order
    // them, so the comparator must fall back to `id` (code-point compare,
    // same style as the words sort) or the materialized body/sha becomes
    // input-order-dependent.
    const categoryRows = [
      makeCategoryRow({ id: 'cat-b', sortOrder: 0, name: 'Category B' }),
      makeCategoryRow({ id: 'cat-a', sortOrder: 0, name: 'Category A' }),
    ];
    const permutedCategories = [categoryRows[1]!, categoryRows[0]!];

    const canonical = materialize(baseInput({ categories: categoryRows, words: [] }));
    const permuted = materialize(baseInput({ categories: permutedCategories, words: [] }));

    expect(canonical.snapshot.categories.map((c) => c.id)).toEqual(['cat-a', 'cat-b']);
    expect(permuted.body).toBe(canonical.body);
    expect(permuted.sha256).toBe(canonical.sha256);
    expect(permuted.snapshot).toEqual(canonical.snapshot);
  });

  it('maps sortOrder → order and snake-case rows → payload field names exactly', () => {
    const result = materialize(
      baseInput({
        categories: [makeCategoryRow({ sortOrder: 4 })],
      }),
    );

    expect(result.snapshot.categories[0]).toStrictEqual({
      id: 'cat-a',
      name: 'Category A',
      emoji: '🔤',
      color: '#123456',
      order: 4,
      enabled: true,
      locale: 'en',
    });

    expect(result.snapshot.words[0]).toStrictEqual({
      id: 'word-a',
      categoryId: 'cat-a',
      text: 'APPLE',
      hint: 'A fruit',
      difficulty: 'easy',
      enabled: true,
    });
  });

  it('throws MaterializeError("schema") when a row violates the 1.1 schema', () => {
    // Hand-tampered row: trailing whitespace fails the normalized-whitespace
    // refinement even though it passes the base word-text pattern.
    const input = baseInput({ words: [makeWordRow({ text: 'A ' })] });

    expect(() => materialize(input)).toThrow(MaterializeError);

    try {
      materialize(input);
      expect.unreachable('materialize should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(MaterializeError);
      expect((error as MaterializeError).reason).toBe('schema');
    }
  });

  it('throws MaterializeError("budget") when body gzips over the limit', () => {
    const largeWords: WordRow[] = Array.from({ length: 200 }, (_, i) =>
      makeWordRow({
        id: `word-${i}`,
        categoryId: 'cat-a',
        text: alphaToken(i),
        hint: `Hint describing word number ${i} in careful detail for testing purposes`,
      }),
    );
    const input = baseInput({ words: largeWords });

    expect(() => materialize(input, { budgetBytes: 1024 })).toThrow(MaterializeError);

    try {
      materialize(input, { budgetBytes: 1024 });
      expect.unreachable('materialize should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(MaterializeError);
      expect((error as MaterializeError).reason).toBe('budget');
    }
  });

  it('stamps schemaVersion 1.1, contentVersion and publishedAt from input', () => {
    const result = materialize(baseInput({ contentVersion: 42, publishedAt: '2026-01-02T03:04:05.000Z' }));

    expect(result.snapshot.schemaVersion).toBe(SCHEMA_VERSION);
    expect(result.snapshot.schemaVersion).toBe('1.1');
    expect(result.snapshot.contentVersion).toBe(42);
    expect(result.snapshot.publishedAt).toBe('2026-01-02T03:04:05.000Z');
  });
});
