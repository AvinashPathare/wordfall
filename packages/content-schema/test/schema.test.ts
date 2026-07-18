import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { WORD_TEXT_RE, parseSnapshot } from '../src/schema';

const fixturesDir = path.join(__dirname, '..', 'fixtures');

function loadJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(path.join(fixturesDir, relativePath), 'utf8'));
}

function loadText(relativePath: string): string {
  return readFileSync(path.join(fixturesDir, relativePath), 'utf8');
}

// Deep clone via JSON round-trip so per-test mutations never leak across tests.
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const valid = loadJson('valid.json');
const futureMinor = loadJson('future-minor.json');
const futureMajor = loadJson('future-major.json');
const missingFields = loadJson('malformed/missing-fields.json');
const truncatedText = loadText('malformed/truncated.json');

describe('parseSnapshot', () => {
  it('parses the PRD sample payload', () => {
    expect(parseSnapshot(valid)).not.toBeNull();
  });

  it('accepts future minor versions and strips unknown fields', () => {
    const s = parseSnapshot(futureMinor);
    expect(s).not.toBeNull();
    expect((s as any).categories[0].newFancyField).toBeUndefined();
  });

  it('rejects unknown major versions', () => {
    expect(parseSnapshot(futureMajor)).toBeNull();
  });

  it('rejects missing required fields', () => {
    expect(parseSnapshot(missingFields)).toBeNull();
  });

  it('rejects words violating charset/length', () => {
    const withAccent = clone(valid) as any;
    withAccent.words[0].text = 'CAFÉ';
    expect(parseSnapshot(withAccent)).toBeNull();

    const tooShort = clone(valid) as any;
    tooShort.words[0].text = 'A';
    expect(parseSnapshot(tooShort)).toBeNull();
  });

  describe('never throws', () => {
    it('returns null for undefined', () => {
      expect(parseSnapshot(undefined)).toBeNull();
    });

    it('returns null for a number', () => {
      expect(parseSnapshot(42)).toBeNull();
    });

    it('returns null for the raw (unparsed, invalid-JSON) truncated fixture text', () => {
      // Deliberately pass the string itself — NOT JSON.parse(truncatedText) —
      // to prove parseSnapshot never throws even on garbage input shapes.
      expect(parseSnapshot(truncatedText)).toBeNull();
    });
  });

  describe('config.maxWrong bounds', () => {
    it('rejects maxWrong of 0 (below min)', () => {
      const tooLow = clone(valid) as any;
      tooLow.config.maxWrong = 0;
      expect(parseSnapshot(tooLow)).toBeNull();
    });

    it('rejects maxWrong of 11 (above max)', () => {
      const tooHigh = clone(valid) as any;
      tooHigh.config.maxWrong = 11;
      expect(parseSnapshot(tooHigh)).toBeNull();
    });
  });

  it('passes through unknown config keys (D9 forward-compat, e.g. a killSwitch)', () => {
    const withKillSwitch = clone(valid) as any;
    withKillSwitch.config.killSwitch = true;
    const s = parseSnapshot(withKillSwitch);
    expect(s).not.toBeNull();
    expect((s as any).config.killSwitch).toBe(true);
  });
});

describe('word text whitespace normalization', () => {
  it('rejects trailing whitespace ("A ")', () => {
    const trailing = clone(valid) as any;
    trailing.words[0].text = 'A ';
    expect(parseSnapshot(trailing)).toBeNull();
  });

  it('rejects doubled internal spaces ("B  C")', () => {
    const doubled = clone(valid) as any;
    doubled.words[0].text = 'B  C';
    expect(parseSnapshot(doubled)).toBeNull();
  });

  it('rejects leading whitespace (" DOG")', () => {
    const leading = clone(valid) as any;
    leading.words[0].text = ' DOG';
    expect(parseSnapshot(leading)).toBeNull();
  });

  it('still accepts a single-space-separated word ("STAR WARS")', () => {
    const singleSpace = clone(valid) as any;
    singleSpace.words[0].text = 'STAR WARS';
    expect(parseSnapshot(singleSpace)).not.toBeNull();
  });
});

describe('fixtures self-check', () => {
  it('valid.json words all match WORD_TEXT_RE', () => {
    const words = (valid as any).words as Array<{ text: string }>;
    expect(words.length).toBeGreaterThan(0);
    for (const word of words) {
      expect(word.text).toMatch(WORD_TEXT_RE);
    }
  });
});

describe('1.1 length caps and strict publishedAt (approved amendment)', () => {
  it('rejects category id over 64 chars', () => {
    const atCap = clone(valid) as any;
    atCap.categories[0].id = 'x'.repeat(64);
    expect(parseSnapshot(atCap)).not.toBeNull();

    const overCap = clone(valid) as any;
    overCap.categories[0].id = 'x'.repeat(65);
    expect(parseSnapshot(overCap)).toBeNull();
  });

  it('rejects word id / categoryId over 64 chars', () => {
    const idAtCap = clone(valid) as any;
    idAtCap.words[0].id = 'x'.repeat(64);
    expect(parseSnapshot(idAtCap)).not.toBeNull();

    const idOverCap = clone(valid) as any;
    idOverCap.words[0].id = 'x'.repeat(65);
    expect(parseSnapshot(idOverCap)).toBeNull();

    const categoryIdAtCap = clone(valid) as any;
    categoryIdAtCap.words[0].categoryId = 'x'.repeat(64);
    expect(parseSnapshot(categoryIdAtCap)).not.toBeNull();

    const categoryIdOverCap = clone(valid) as any;
    categoryIdOverCap.words[0].categoryId = 'x'.repeat(65);
    expect(parseSnapshot(categoryIdOverCap)).toBeNull();
  });

  it('rejects emoji over 16 chars', () => {
    const atCap = clone(valid) as any;
    atCap.categories[0].emoji = 'x'.repeat(16);
    expect(parseSnapshot(atCap)).not.toBeNull();

    const overCap = clone(valid) as any;
    overCap.categories[0].emoji = 'x'.repeat(17);
    expect(parseSnapshot(overCap)).toBeNull();
  });

  it('rejects locale over 35 chars', () => {
    const atCap = clone(valid) as any;
    atCap.categories[0].locale = 'x'.repeat(35);
    expect(parseSnapshot(atCap)).not.toBeNull();

    const overCap = clone(valid) as any;
    overCap.categories[0].locale = 'x'.repeat(36);
    expect(parseSnapshot(overCap)).toBeNull();
  });

  it('rejects non-ISO publishedAt', () => {
    const noSeconds = clone(valid) as any;
    noSeconds.publishedAt = '2026-07-17T10:00Z';
    expect(parseSnapshot(noSeconds)).toBeNull();
  });

  it('accepts publishedAt with seconds', () => {
    const withSeconds = clone(valid) as any;
    withSeconds.publishedAt = '2026-07-17T10:00:00Z';
    expect(parseSnapshot(withSeconds)).not.toBeNull();
  });

  it('accepts publishedAt with milliseconds, for Date#toISOString compatibility (load-bearing for D2\'s materializer)', () => {
    const withMillis = clone(valid) as any;
    withMillis.publishedAt = '2026-07-17T10:00:00.000Z';
    expect(parseSnapshot(withMillis)).not.toBeNull();
  });

  it('rejects more than 200 categories', () => {
    const template = (valid as any).categories[0];

    const atCap = clone(valid) as any;
    atCap.categories = Array.from({ length: 200 }, (_, i) => ({ ...template, id: `${template.id}-${i}` }));
    expect(parseSnapshot(atCap)).not.toBeNull();

    const overCap = clone(valid) as any;
    overCap.categories = Array.from({ length: 201 }, (_, i) => ({ ...template, id: `${template.id}-${i}` }));
    expect(parseSnapshot(overCap)).toBeNull();
  });

  it('rejects more than 20000 words', () => {
    const template = (valid as any).words[0];

    const atCap = clone(valid) as any;
    atCap.words = Array.from({ length: 20000 }, (_, i) => ({ ...template, id: `${template.id}-${i}` }));
    expect(parseSnapshot(atCap)).not.toBeNull();

    const overCap = clone(valid) as any;
    overCap.words = Array.from({ length: 20001 }, (_, i) => ({ ...template, id: `${template.id}-${i}` }));
    expect(parseSnapshot(overCap)).toBeNull();
  });

  it('still accepts future minor versions after 1.1 tightening', () => {
    expect(parseSnapshot(futureMinor)).not.toBeNull();
  });
});
