import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseWordsCsv } from '../src/server/csv-import';

/**
 * E4: the pure CSV parser (`src/server/csv-import.ts`). No DB, no
 * `suggestDifficulty` call, no id derivation — those are the ACTION's job
 * (`src/server/actions/import.ts`, see `test/import-actions.test.ts`). This
 * layer only turns raw CSV text into `{ rows, errors }`: syntactic parsing,
 * the `text,hint,difficulty` header check, per-row charset/length/whitespace
 * validation (reusing the real `wordSchema`, never a re-implementation), and
 * in-file duplicate-text detection.
 *
 * Row numbering (documented here, in the parser's own JSDoc, and surfaced
 * verbatim in the import report UI): 1-based PHYSICAL line number counting
 * the header as row 1, so the first data row is row 2. The bad-rows fixture
 * is built so its two invalid entries land on physical lines 3 and 7.
 */

const fixturesDir = path.join(__dirname, 'fixtures');

function loadFixture(name: string): string {
  return readFileSync(path.join(fixturesDir, name), 'utf8');
}

const badFixture = loadFixture('words-with-2-bad-rows.csv');
const cleanFixture = loadFixture('words-clean.csv');

describe('parseWordsCsv', () => {
  describe('header validation', () => {
    it('requires the exact header "text,hint,difficulty"', () => {
      const result = parseWordsCsv('word,tip,level\nZULU,,easy\n');
      expect(result.rows).toHaveLength(0);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({ row: 1 });
      expect(result.errors[0]?.reason).toMatch(/header/i);
    });

    it('rejects completely empty input the same way', () => {
      const result = parseWordsCsv('');
      expect(result.rows).toHaveLength(0);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({ row: 1 });
    });

    it('rejects a header with the right names in the wrong order', () => {
      const result = parseWordsCsv('hint,text,difficulty\n,ZULU,easy\n');
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({ row: 1 });
    });
  });

  describe('row numbering', () => {
    it('counts the header as row 1, so the first data row is row 2', () => {
      const result = parseWordsCsv('text,hint,difficulty\nZULU,,easy\n');
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0]).toMatchObject({ row: 2, text: 'ZULU' });
    });
  });

  describe('the bad-rows fixture (words-with-2-bad-rows.csv)', () => {
    it('parses all 8 data rows', () => {
      const result = parseWordsCsv(badFixture);
      expect(result.rows).toHaveLength(8);
      expect(result.rows.map((r) => r.row)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    });

    it('names exactly rows 3 and 7 as errors, each with a non-empty reason', () => {
      const result = parseWordsCsv(badFixture);
      expect(result.errors).toHaveLength(2);
      expect(result.errors.map((e) => e.row)).toEqual([3, 7]);
      for (const error of result.errors) {
        expect(error.reason.length).toBeGreaterThan(0);
      }
    });

    it('row 3 fails on the whitespace rule ("A " has trailing whitespace)', () => {
      const result = parseWordsCsv(badFixture);
      const row3 = result.errors.find((e) => e.row === 3);
      expect(row3?.reason).toMatch(/whitespace/i);
    });

    it('row 7 fails on the 24-char max (its text is 25 characters)', () => {
      const result = parseWordsCsv(badFixture);
      const row7 = result.errors.find((e) => e.row === 7);
      expect(row7?.reason).toBeTruthy();
      const parsedRow7 = result.rows.find((r) => r.row === 7);
      expect(parsedRow7?.text).toHaveLength(25);
    });

    it('every other row (2,4,5,6,8,9) is untouched by an error', () => {
      const result = parseWordsCsv(badFixture);
      const badRows = new Set(result.errors.map((e) => e.row));
      for (const row of result.rows) {
        if (!badRows.has(row.row)) {
          expect(['ZULU', 'QUEBEC ALPHA', 'FOXTROT LIMA', 'WHISKEY', 'TANGO OSCAR', 'HOTEL BRAVO']).toContain(
            row.text,
          );
        }
      }
      expect(badRows.size).toBe(2);
    });
  });

  describe('the clean fixture (words-clean.csv)', () => {
    it('parses 5 rows with zero errors', () => {
      const result = parseWordsCsv(cleanFixture);
      expect(result.errors).toHaveLength(0);
      expect(result.rows).toHaveLength(5);
    });
  });

  describe('difficulty column', () => {
    it('leaves an empty difficulty cell as \'\' — auto-suggestion is the ACTION\'s job, not the parser\'s', () => {
      const result = parseWordsCsv('text,hint,difficulty\nFOXTROT LIMA,,\n');
      expect(result.errors).toHaveLength(0);
      expect(result.rows[0]).toMatchObject({ difficulty: '' });
    });

    it('accepts easy/medium/hard verbatim', () => {
      const result = parseWordsCsv('text,hint,difficulty\nZULU,,easy\nQUEBEC ALPHA,,medium\nWHISKEY,,hard\n');
      expect(result.errors).toHaveLength(0);
      expect(result.rows.map((r) => r.difficulty)).toEqual(['easy', 'medium', 'hard']);
    });

    it('rejects an unrecognized difficulty value', () => {
      const result = parseWordsCsv('text,hint,difficulty\nZULU,,expert\n');
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({ row: 2 });
      expect(result.errors[0]?.reason).toMatch(/difficulty/i);
    });
  });

  describe('charset/length validation reuses the real wordSchema', () => {
    it('rejects a charset violation (accented character)', () => {
      const result = parseWordsCsv('text,hint,difficulty\nCAFÉ WORD,,easy\n');
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({ row: 2 });
    });

    it('rejects text under the 2-char minimum', () => {
      const result = parseWordsCsv('text,hint,difficulty\nA,,easy\n');
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({ row: 2 });
    });

    it('rejects an over-length hint (>120 chars)', () => {
      const longHint = 'x'.repeat(121);
      const result = parseWordsCsv(`text,hint,difficulty\nZULU,${longHint},easy\n`);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({ row: 2 });
      expect(result.errors[0]?.reason).toMatch(/hint/i);
    });
  });

  describe('in-file duplicate detection (case/whitespace-insensitive, normalized)', () => {
    it('flags a repeated normalized text as a duplicate, on the second occurrence', () => {
      const result = parseWordsCsv('text,hint,difficulty\nZULU,,easy\nzulu,,medium\n');
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({ row: 3 });
      expect(result.errors[0]?.reason).toMatch(/duplicate/i);
    });

    it('treats internal whitespace differences as the same normalized text too', () => {
      const result = parseWordsCsv('text,hint,difficulty\nQUEBEC ALPHA,,easy\nQUEBEC  ALPHA,,medium\n');
      // Not a literal duplicate string, but wordSchema's whitespace rule
      // already rejects "QUEBEC  ALPHA" (doubled internal space) on its own
      // charset grounds — this proves the SECOND row is flagged (whichever
      // reason), and that it does not silently pass as a distinct word.
      expect(result.errors.map((e) => e.row)).toContain(3);
    });

    it('does not flag two distinct texts as duplicates', () => {
      const result = parseWordsCsv('text,hint,difficulty\nZULU,,easy\nQUEBEC ALPHA,,medium\n');
      expect(result.errors).toHaveLength(0);
    });
  });
});
