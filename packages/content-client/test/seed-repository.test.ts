import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { parseSnapshot, type ContentSnapshot } from '@wordfall/content-schema';
import { SeedContentRepository } from '../src/seed-repository';
// Value import (not `import type`) straight from the package barrel: proves
// composition roots (apps) can validate their own bundled seed JSON via
// `@wordfall/content-client`'s public surface without importing
// @wordfall/content-schema directly, which their §2 boundary forbids.
import { parseSnapshot as parseSnapshotFromBarrel } from '../src/index';

// The PRD sample payload lives in @wordfall/content-schema's fixtures dir —
// it's the canonical contract fixture (Task C1). content-schema's public API
// only exports "." (see its package.json), so this reads the JSON file
// straight off disk rather than growing that package's exports surface.
const fixturePath = path.join(__dirname, '..', '..', 'content-schema', 'fixtures', 'valid.json');

/** Loads and parses the canonical fixture; throws if it ever stops validating. */
function loadValidSnapshot(): ContentSnapshot {
  const raw = JSON.parse(readFileSync(fixturePath, 'utf8'));
  const parsed = parseSnapshot(raw);
  if (!parsed) {
    throw new Error('content-schema fixtures/valid.json failed to parse against parseSnapshot');
  }
  return parsed;
}

// Deep clone via JSON round-trip so per-test mutations never leak across tests.
function clone(snapshot: ContentSnapshot): ContentSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as ContentSnapshot;
}

describe('SeedContentRepository', () => {
  it('the seed fixture validates against parseSnapshot', () => {
    expect(() => loadValidSnapshot()).not.toThrow();
  });

  it('getSnapshot resolves to the seed snapshot and never rejects', async () => {
    const seed = loadValidSnapshot();
    const repo = new SeedContentRepository(seed);

    await expect(repo.getSnapshot()).resolves.toEqual(seed);
  });

  it('getCategories returns enabled-only categories sorted by order', async () => {
    const seed = clone(loadValidSnapshot());
    // Disable one category and scramble the array order so the test can't
    // pass by accident from the fixture already being sorted/all-enabled.
    seed.categories = [...seed.categories].reverse();
    const disabledId = seed.categories[0]!.id;
    seed.categories = seed.categories.map((category) =>
      category.id === disabledId ? { ...category, enabled: false } : category
    );
    const repo = new SeedContentRepository(seed);

    const categories = await repo.getCategories();

    expect(categories.every((category) => category.enabled)).toBe(true);
    expect(categories.some((category) => category.id === disabledId)).toBe(false);
    expect(categories.map((category) => category.order)).toEqual(
      [...categories.map((category) => category.order)].sort((a, b) => a - b)
    );
  });

  it('a category whose words are all disabled is filtered out (F-CAT-02/04)', async () => {
    const seed = clone(loadValidSnapshot());
    const targetCategoryId = seed.categories[0]!.id;
    // Every category in the fixture has at least one enabled word; disable
    // all of the target category's words so it becomes unplayable.
    seed.words = seed.words.map((word) =>
      word.categoryId === targetCategoryId ? { ...word, enabled: false } : word
    );
    const repo = new SeedContentRepository(seed);

    const categories = await repo.getCategories();

    expect(categories.some((category) => category.id === targetCategoryId)).toBe(false);
  });

  it('getWords returns only enabled words for the given category', async () => {
    const seed = clone(loadValidSnapshot());
    const targetCategoryId = seed.words[0]!.categoryId;
    const disabledWordId = seed.words[0]!.id;
    seed.words = seed.words.map((word) => (word.id === disabledWordId ? { ...word, enabled: false } : word));
    const repo = new SeedContentRepository(seed);

    const words = await repo.getWords(targetCategoryId);

    expect(words.every((word) => word.enabled)).toBe(true);
    expect(words.every((word) => word.categoryId === targetCategoryId)).toBe(true);
    expect(words.some((word) => word.id === disabledWordId)).toBe(false);
  });

  it('getWords returns an empty array for a category with no words', async () => {
    const seed = loadValidSnapshot();
    const repo = new SeedContentRepository(seed);

    await expect(repo.getWords('does-not-exist')).resolves.toEqual([]);
  });

  it('sync always resolves failed/network with latencyMs 0 — a seed pack has nothing to sync with', async () => {
    const seed = loadValidSnapshot();
    const repo = new SeedContentRepository(seed);

    await expect(repo.sync()).resolves.toEqual({ result: 'failed', reason: 'network', latencyMs: 0 });
  });
});

describe('content-client barrel', () => {
  it('re-exports parseSnapshot as a value (not just a type), so app composition roots can validate their seed without importing @wordfall/content-schema', () => {
    const raw = JSON.parse(readFileSync(fixturePath, 'utf8'));
    expect(parseSnapshotFromBarrel(raw)).not.toBeNull();
  });
});
