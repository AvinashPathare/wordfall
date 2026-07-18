import { z } from 'zod';

/**
 * Charset for a playable word: must start with a letter, then up to 23 more
 * letters/spaces/apostrophes/hyphens (2-24 chars total, enforced by `.min(2)`
 * / `.max(24)` on the field, not by this pattern alone).
 */
export const WORD_TEXT_RE = /^[A-Za-z][A-Za-z '\-]{0,23}$/;

export const categorySchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(40),
  emoji: z.string().min(1).max(16),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  order: z.number().int(),
  enabled: z.boolean(),
  locale: z.string().max(35).default('en'),
});

/**
 * A word's `text` must already be in normalized-whitespace form — no
 * leading/trailing whitespace, no doubled internal spaces — so it round-trips
 * through game-core's `normalizeWord` (which trims first) without collapsing
 * below the 2-char minimum (mirrors B1's rules; see final-review-findings #3).
 */
function isNormalizedWhitespace(text: string): boolean {
  return text === text.trim().replace(/\s+/g, ' ');
}

export const wordSchema = z.object({
  id: z.string().min(1).max(64),
  categoryId: z.string().min(1).max(64),
  text: z
    .string()
    .min(2)
    .max(24)
    .regex(WORD_TEXT_RE)
    .refine(isNormalizedWhitespace, {
      message: 'word text must not have leading/trailing whitespace or doubled internal spaces',
    }),
  hint: z.string().max(120).default(''),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('easy'),
  enabled: z.boolean(),
});

export const contentSnapshotSchema = z.object({
  schemaVersion: z.string().regex(/^\d+\.\d+$/),
  contentVersion: z.number().int().positive(),
  // `.datetime()` does the real calendar/format (and UTC-`Z`-only) validation;
  // zod 4 leaves seconds optional by default, so the regex adds the
  // seconds-presence requirement this amendment calls for. Fractional seconds
  // stay optional — D2's materializer stamps this via `toISOString()`, which
  // always emits milliseconds (e.g. `...T10:00:00.000Z`).
  publishedAt: z.string().datetime().regex(/T\d{2}:\d{2}:\d{2}/, 'publishedAt must include seconds'),
  config: z.object({ maxWrong: z.number().int().min(1).max(10).default(6) }).passthrough(),
  categories: z.array(categorySchema).max(200),
  words: z.array(wordSchema).max(20000),
});

export type ContentSnapshot = z.infer<typeof contentSnapshotSchema>;
export type Category = z.infer<typeof categorySchema>;
export type Word = z.infer<typeof wordSchema>;

/**
 * Extracts the major version number from a `schemaVersion` string that has
 * already been validated against `/^\d+\.\d+$/` (so the split always yields a
 * numeric major segment).
 */
function majorVersionOf(schemaVersion: string): number {
  const majorSegment = schemaVersion.split('.')[0] ?? '';
  return Number(majorSegment);
}

/**
 * Parses and validates an untrusted content snapshot payload.
 *
 * Accepts any `schemaVersion` whose major component is `1` (forward-compatible
 * with future minor versions — unknown fields at any level are silently
 * stripped, per zod's default `z.object()` behavior). Rejects payloads with an
 * unrecognized major version or that otherwise fail shape validation.
 *
 * Never throws: `data` may be anything (including a raw, possibly-invalid
 * JSON string that was never `JSON.parse`d) and this always resolves to
 * either a validated snapshot or `null`.
 */
export function parseSnapshot(data: unknown): ContentSnapshot | null {
  const result = contentSnapshotSchema.safeParse(data);
  if (!result.success) {
    return null;
  }

  if (majorVersionOf(result.data.schemaVersion) !== 1) {
    return null;
  }

  return result.data;
}
