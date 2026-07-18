import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { auditLog, categories, words } from '../drizzle/schema';
import { openDraftFor, upsertPatches } from '../src/server/changesets';
import type { PatchEntry } from '../src/server/changesets';
import type { Db } from '../src/server/db';
import type { Finding } from '../src/server/validate-changeset';
import { overrideProfanity, validateChangeset } from '../src/server/validate-changeset';
import type { Session } from '../src/server/session';
import { createTestDb } from './helpers/pglite';

/**
 * E5: `validateChangeset`'s publish-blocking gates, plus the audited
 * `overrideProfanity` escape hatch. One fixture changeset
 * (`seedFixture`) exercises every `Finding.rule` at once (plan Task E5
 * discipline: "ONE fixture changeset exercising every gate"), designed so
 * each category isolates one or two concerns and nothing accidentally trips
 * an unrelated gate (e.g. every category other than the two pack-size
 * fixtures carries enough enabled words to never trip `pack-small`/
 * `pack-tiny` itself).
 */

function makeSession(overrides: Partial<Session> = {}): Session {
  return { userId: 'user-1', email: 'editor@example.com', role: 'editor', sso: true, ...overrides };
}

const VALID_COLOR = '#A78BFA'; // contrast ratio >= 4.5 against Night (same fixture value `test/category-actions.test.ts` uses).
const LOW_CONTRAST_COLOR = '#3B2B4E'; // contrast ratio < 4.5 against Night.

function categoryPatch(id: string, overrides: Partial<Record<string, unknown>> = {}): PatchEntry {
  return {
    entity: 'category',
    entityId: id,
    patch: {
      id,
      name: id,
      slug: id,
      emoji: '🔹',
      color: VALID_COLOR,
      sortOrder: 0,
      enabled: true,
      locale: 'en',
      ...overrides,
    },
  };
}

function wordPatch(categoryId: string, id: string, text: string, hint: string, enabled = true): PatchEntry {
  return {
    entity: 'word',
    entityId: id,
    patch: { id, categoryId, text, hint, difficulty: 'easy', enabled },
  };
}

const NATO = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliett'];

/** `count` distinct, schema-clean, non-duplicate, non-profane, non-empty-hint word patches for `categoryId` — filler so a category's own word count never trips `pack-small`/`pack-tiny` when that's not the concern under test. */
function cleanWordPatches(categoryId: string, count: number): PatchEntry[] {
  return NATO.slice(0, count).map((name) => wordPatch(categoryId, `${categoryId}-${name.toLowerCase()}`, name, `Hint for ${name}`));
}

/**
 * Builds the shared fixture changeset in `db` for `session` and returns its
 * id. Five categories, each isolating a distinct set of concerns:
 *
 * - `critters`: a LIVE category (already published) whose words mix a live
 *   duplicate/schema/profanity/empty-hint patch set with ONE untouched live
 *   word (`critters-old-invalid`) that fails `wordSchema` despite carrying
 *   no patch in this changeset at all — proving `validateChangeset` reports
 *   schema problems on live-only rows, not just patched ones. Padded with
 *   six clean filler words so its own enabled-word count (13) never trips
 *   `pack-small`/`pack-tiny`.
 * - `gadgets`: exactly 9 enabled, otherwise-clean words → `pack-small` warn.
 * - `trinkets`: exactly 4 enabled, otherwise-clean words → `pack-tiny` block.
 * - `shadowbox`: 10 clean words but a low-contrast color → `contrast` block.
 * - `brokencat`: an empty `name` (`schema` block) on a `enabled: false`
 *   category with zero words — proving disabled categories are exempt from
 *   the pack-size gates (0 enabled words would otherwise be `pack-tiny`).
 */
async function seedFixture(db: Db, session: Session): Promise<number> {
  const changesetId = await openDraftFor(db, session);

  await db.insert(categories).values({
    id: 'critters',
    name: 'Critters',
    slug: 'critters',
    emoji: '🦊',
    color: VALID_COLOR,
    sortOrder: 0,
    enabled: true,
    locale: 'en',
  });
  await db.insert(words).values([
    { id: 'critters-cat', categoryId: 'critters', text: 'Cat', hint: 'Domestic pet', difficulty: 'easy', enabled: true },
    {
      id: 'critters-old-invalid',
      categoryId: 'critters',
      text: 'Old!!Word',
      hint: 'Legacy dirty data, never touched by this changeset',
      difficulty: 'easy',
      enabled: true,
    },
  ]);

  const entries: PatchEntry[] = [
    categoryPatch('gadgets', { name: 'Gadgets', sortOrder: 1 }),
    categoryPatch('trinkets', { name: 'Trinkets', sortOrder: 2 }),
    categoryPatch('shadowbox', { name: 'Shadowbox', sortOrder: 3, color: LOW_CONTRAST_COLOR }),
    categoryPatch('brokencat', { name: '', sortOrder: 4, enabled: false }),

    // `critters` words: intra-category duplicate pair (normalized "cat"),
    // a schema-violating patched word, a profanity hit via the `obscenity`
    // EN preset (hint field) and one via the custom list (text field), and
    // an empty-hint warn.
    wordPatch('critters', 'critters-cat-dup', 'CAT  ', 'Feline'),
    wordPatch('critters', 'critters-badtext', 'C4t9', 'Bad characters'),
    // Deliberately the repo's single real (mild) profanity term: only a real
    // term proves the `obscenity` englishDataset preset is actually wired,
    // not just the custom list — do not add others.
    wordPatch('critters', 'critters-badhint', 'Puppy', 'such an ass move, buddy'),
    wordPatch('critters', 'critters-zorblag', 'Zorblag', 'weird custom slur test'),
    wordPatch('critters', 'critters-emptyhint', 'Rabbit', ''),
    ...cleanWordPatches('critters', 6),

    ...cleanWordPatches('gadgets', 9),
    ...cleanWordPatches('trinkets', 4),
    ...cleanWordPatches('shadowbox', 10),
  ];

  await upsertPatches(db, changesetId, entries);
  return changesetId;
}

function findingsFor(findings: readonly Finding[], entityId: string): Finding[] {
  return findings.filter((f) => f.entityId === entityId);
}

describe('validateChangeset', () => {
  it('reports every gate at once against the fixture changeset (POST-PATCH overlay)', async () => {
    const db = await createTestDb();
    const session = makeSession();
    const changesetId = await seedFixture(db, session);

    const findings = await validateChangeset(db, changesetId);

    // schema: a patched word with an invalid charset.
    expect(findingsFor(findings, 'critters-badtext')).toEqual([
      expect.objectContaining({ entity: 'word', field: 'text', rule: 'schema', severity: 'block' }),
    ]);

    // schema: an UNTOUCHED live word (no patch in this changeset at all).
    expect(findingsFor(findings, 'critters-old-invalid')).toEqual([
      expect.objectContaining({ entity: 'word', field: 'text', rule: 'schema', severity: 'block' }),
    ]);

    // schema: a patched category with an invalid field (empty name).
    expect(findingsFor(findings, 'brokencat')).toEqual([
      expect.objectContaining({ entity: 'category', field: 'name', rule: 'schema', severity: 'block' }),
    ]);

    // duplicate: BOTH normalized-duplicate words are reported ("Cat" / "CAT  ").
    expect(findingsFor(findings, 'critters-cat')).toEqual([
      expect.objectContaining({ entity: 'word', field: 'text', rule: 'duplicate', severity: 'block' }),
    ]);
    const dupFindings = findingsFor(findings, 'critters-cat-dup');
    expect(dupFindings).toContainEqual(expect.objectContaining({ rule: 'duplicate', severity: 'block' }));
    // "CAT  " also has doubled/trailing whitespace, itself a schema violation.
    expect(dupFindings).toContainEqual(expect.objectContaining({ rule: 'schema', field: 'text', severity: 'block' }));
    expect(dupFindings).toHaveLength(2);

    // profanity: the `obscenity` EN preset catches a hit in `hint`.
    expect(findingsFor(findings, 'critters-badhint')).toEqual([
      expect.objectContaining({ entity: 'word', field: 'hint', rule: 'profanity', severity: 'block' }),
    ]);

    // profanity: the custom list (`profanity-list.ts`) catches a hit in `text`.
    expect(findingsFor(findings, 'critters-zorblag')).toEqual([
      expect.objectContaining({ entity: 'word', field: 'text', rule: 'profanity', severity: 'block' }),
    ]);

    // empty-hint: warn, not block.
    expect(findingsFor(findings, 'critters-emptyhint')).toEqual([
      expect.objectContaining({ entity: 'word', field: 'hint', rule: 'empty-hint', severity: 'warn' }),
    ]);

    // pack-small: 9 enabled words, warn.
    expect(findingsFor(findings, 'gadgets')).toEqual([
      expect.objectContaining({ entity: 'category', field: 'words', rule: 'pack-small', severity: 'warn' }),
    ]);

    // pack-tiny: 4 enabled words, block.
    expect(findingsFor(findings, 'trinkets')).toEqual([
      expect.objectContaining({ entity: 'category', field: 'words', rule: 'pack-tiny', severity: 'block' }),
    ]);

    // contrast: block on a low-contrast category color.
    expect(findingsFor(findings, 'shadowbox')).toEqual([
      expect.objectContaining({ entity: 'category', field: 'color', rule: 'contrast', severity: 'block' }),
    ]);

    // disabled-category exemption: `brokencat` (enabled: false, 0 words)
    // gets its schema finding but NEVER a pack-tiny/pack-small finding.
    expect(findingsFor(findings, 'brokencat').some((f) => f.rule === 'pack-tiny' || f.rule === 'pack-small')).toBe(false);

    // `critters` itself (the category entity) and every clean filler word
    // report nothing at all — the padding never trips a gate of its own.
    expect(findingsFor(findings, 'critters')).toHaveLength(0);
    for (const name of ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot']) {
      expect(findingsFor(findings, `critters-${name}`)).toHaveLength(0);
    }

    // Every rule in the `Finding` union is exercised by this one fixture.
    const rulesSeen = new Set(findings.map((f) => f.rule));
    expect(rulesSeen).toEqual(
      new Set(['schema', 'duplicate', 'profanity', 'empty-hint', 'pack-small', 'pack-tiny', 'contrast']),
    );
  });

  it('returns [] for a changeset with no categories at all', async () => {
    const db = await createTestDb();
    const session = makeSession();
    const changesetId = await openDraftFor(db, session);

    expect(await validateChangeset(db, changesetId)).toEqual([]);
  });

  it('returns [] for an all-clean changeset (valid contrast, 10 enabled clean words, no duplicates/profanity/empty hints)', async () => {
    const db = await createTestDb();
    const session = makeSession();
    const changesetId = await openDraftFor(db, session);

    await upsertPatches(db, changesetId, [categoryPatch('safe', { name: 'Safe' }), ...cleanWordPatches('safe', 10)]);

    expect(await validateChangeset(db, changesetId)).toEqual([]);
  });
});

describe('overrideProfanity', () => {
  it('rejects a null session with 401 and writes no audit row', async () => {
    const db = await createTestDb();
    const session = makeSession();
    const changesetId = await seedFixture(db, session);

    await expect(overrideProfanity(db, null, changesetId, 'critters-zorblag', 'reviewed')).rejects.toThrowError(
      expect.objectContaining({ status: 401 }),
    );
    expect(await db.select().from(auditLog)).toHaveLength(0);
  });

  it('rejects an empty/whitespace reason with a field error, writing no audit row', async () => {
    const db = await createTestDb();
    const session = makeSession();
    const changesetId = await seedFixture(db, session);

    const result = await overrideProfanity(db, session, changesetId, 'critters-zorblag', '   ');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors).toHaveProperty('reason');
    }
    expect(await db.select().from(auditLog)).toHaveLength(0);

    // Findings are unaffected: the profanity hit is still `block`.
    const findings = await validateChangeset(db, changesetId);
    expect(findingsFor(findings, 'critters-zorblag')).toEqual([expect.objectContaining({ severity: 'block' })]);
  });

  it('404s for an entityId not in the effective view', async () => {
    const db = await createTestDb();
    const session = makeSession();
    const changesetId = await seedFixture(db, session);

    await expect(overrideProfanity(db, session, changesetId, 'no-such-entity', 'reviewed')).rejects.toThrowError(
      expect.objectContaining({ status: 404 }),
    );
  });

  it('with a non-empty reason: audits the override and downgrades ONLY the matching entity’s profanity findings to warn on the next validate run', async () => {
    const db = await createTestDb();
    const session = makeSession();
    const changesetId = await seedFixture(db, session);

    const result = await overrideProfanity(db, session, changesetId, 'critters-zorblag', 'False positive — reviewed by editorial.');
    expect(result).toEqual({ ok: true });

    const auditRows = await db.select().from(auditLog).where(eq(auditLog.action, 'profanity-override'));
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]).toMatchObject({ actor: session.email, action: 'profanity-override' });
    expect(auditRows[0]?.after).toMatchObject({ entityId: 'critters-zorblag', reason: 'False positive — reviewed by editorial.' });

    const findings = await validateChangeset(db, changesetId);

    // The overridden entity's profanity finding is now a warn...
    expect(findingsFor(findings, 'critters-zorblag')).toEqual([
      expect.objectContaining({ rule: 'profanity', severity: 'warn' }),
    ]);
    // ...but an unrelated profanity finding is untouched.
    expect(findingsFor(findings, 'critters-badhint')).toEqual([
      expect.objectContaining({ rule: 'profanity', severity: 'block' }),
    ]);
  });

  it('override survives even if the flagged entity is edited again by a later patch in the same changeset (keyed to entityId, not text)', async () => {
    const db = await createTestDb();
    const session = makeSession();
    const changesetId = await seedFixture(db, session);

    await overrideProfanity(db, session, changesetId, 'critters-zorblag', 'Reviewed once.');

    // Edit the word again — still profane (still on the custom list), new patch, same entityId.
    await upsertPatches(db, changesetId, [wordPatch('critters', 'critters-zorblag', 'Zorblag', 'still weird but reviewed')]);

    const findings = await validateChangeset(db, changesetId);
    expect(findingsFor(findings, 'critters-zorblag')).toEqual([
      expect.objectContaining({ rule: 'profanity', severity: 'warn' }),
    ]);
  });

  it('folded from E5 review — cross-changeset isolation: an override recorded in changeset A must NOT downgrade the same entityId\'s profanity finding in changeset B', async () => {
    const db = await createTestDb();
    const sessionA = makeSession({ email: 'a@example.com' });
    const sessionB = makeSession({ email: 'b@example.com' });

    const changesetA = await openDraftFor(db, sessionA);
    const changesetB = await openDraftFor(db, sessionB);

    // Two independent drafts (different authors, different changesets) each
    // patch a category with the SAME entityId — plausible whenever two
    // editors each open their own draft against the same not-yet-published
    // category id. `overrideAuditEntityKey` (validate-changeset.ts) encodes
    // the changesetId INTO the audit entity key specifically so an override
    // in one never leaks into the other; this test is the regression proof
    // that encoding actually holds, not just documented.
    const sharedCategory = (): PatchEntry => categoryPatch('shared', { name: 'Zorblag' });
    await upsertPatches(db, changesetA, [sharedCategory(), ...cleanWordPatches('shared', 10)]);
    await upsertPatches(db, changesetB, [sharedCategory(), ...cleanWordPatches('shared', 10)]);

    const overrideResult = await overrideProfanity(db, sessionA, changesetA, 'shared', 'Reviewed in changeset A only.');
    expect(overrideResult).toEqual({ ok: true });

    const findingsA = await validateChangeset(db, changesetA);
    expect(findingsFor(findingsA, 'shared')).toEqual([
      expect.objectContaining({ rule: 'profanity', severity: 'warn' }),
    ]);

    // The SAME entityId, in the OTHER changeset, is untouched by A's override.
    const findingsB = await validateChangeset(db, changesetB);
    expect(findingsFor(findingsB, 'shared')).toEqual([
      expect.objectContaining({ rule: 'profanity', severity: 'block' }),
    ]);
  });
});
