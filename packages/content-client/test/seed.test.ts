import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSnapshot } from '@wordfall/content-schema';

// The committed seed pack this app bundles at build time (D8 plan) — see
// packages/content-client/seed/seed.json. Hand-authored for G1 (the
// automated tooling/generate-seed.ts pipeline needs a live content service,
// which doesn't exist in this task's scope), but must validate exactly like
// any snapshot the real content service would ever serve.
const seedPath = path.join(__dirname, '..', 'seed', 'seed.json');

function loadSeed(): unknown {
  return JSON.parse(readFileSync(seedPath, 'utf8'));
}

describe('committed seed snapshot', () => {
  it('validates against parseSnapshot', () => {
    const parsed = parseSnapshot(loadSeed());
    expect(parsed).not.toBeNull();
  });

  it('every category has at least one enabled word', () => {
    const snapshot = parseSnapshot(loadSeed());
    if (!snapshot) throw new Error('seed failed to parse');

    for (const category of snapshot.categories) {
      const enabledWords = snapshot.words.filter((word) => word.categoryId === category.id && word.enabled);
      expect(enabledWords.length).toBeGreaterThan(0);
    }
  });

  it("every word's categoryId references an existing category", () => {
    const snapshot = parseSnapshot(loadSeed());
    if (!snapshot) throw new Error('seed failed to parse');

    const categoryIds = new Set(snapshot.categories.map((category) => category.id));
    for (const word of snapshot.words) {
      expect(categoryIds.has(word.categoryId)).toBe(true);
    }
  });
});
