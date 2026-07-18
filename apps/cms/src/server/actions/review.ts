import { eq } from 'drizzle-orm';
import { changesets } from '../../../drizzle/schema';
import { applyChangesetPatches } from '../apply-patches';
import type { Db } from '../db';
import { HttpError, requireRole, requireSession } from '../guards';
import type { PublishDeps, PurgeClient } from '../publish';
import { publishChangeset } from '../publish';
import type { Session } from '../session';
import { validateChangeset } from '../validate-changeset';
import type { Finding } from '../validate-changeset';

/**
 * E6: the draft → review → publish status flow (plan Task E6 interfaces).
 * This is the ONLY place that transition is enforced — never inside
 * `publishChangeset` itself (plan Global Constraint: "Status flow ... NEVER
 * inside `publishChangeset`, canary publishes its own draft changeset
 * directly and must keep working"). Mirrors `categories.ts`/`words.ts`'s
 * shape: plain, injectable-`db`/`Session`-taking functions with no
 * `'use server'` directive — the real Server Action wrappers
 * (`review-server-actions.ts`, file-level `'use server'`) are what a Client
 * Component actually imports, for the same client/server-bundle-boundary
 * reason those files' docstrings explain.
 *
 * `submitForReview`/`returnToDraft` throw `HttpError` for every failure
 * (401/403/404/409) — there's no partial-success/field-error shape to
 * return, unlike `categories.ts`'s form-bound mutations. `publish` is the
 * one exception: a `block`-severity finding is an EXPECTED, common outcome
 * an editor/publisher needs to see (not an exceptional error), so it comes
 * back as a normal `{ blocked: true, findings }` result — the 422-with-
 * findings shape the plan calls for — rather than a thrown error. Every
 * OTHER `publish` failure (wrong role, wrong status) is still a thrown
 * `HttpError`, same as the other two functions.
 */

async function loadChangeset(db: Db, changesetId: number): Promise<typeof changesets.$inferSelect> {
  const [row] = await db.select().from(changesets).where(eq(changesets.id, changesetId));
  if (!row) {
    throw new HttpError(404, `No changeset ${changesetId}.`);
  }
  return row;
}

/**
 * Author-only: `session.email` must equal `changeset.author` (403
 * otherwise — 401 first, via `requireSession`, for no session at all).
 * `draft` → `in_review`; 409 if the changeset isn't currently a draft (e.g.
 * already submitted, or already published).
 */
export async function submitForReview(db: Db, session: Session | null, changesetId: number): Promise<void> {
  const actor = requireSession(session);
  const changeset = await loadChangeset(db, changesetId);

  if (changeset.author !== actor.email) {
    throw new HttpError(403, 'Only the changeset author can submit it for review.');
  }
  if (changeset.status !== 'draft') {
    throw new HttpError(409, `Changeset ${changesetId} is not a draft (status: ${changeset.status}).`);
  }

  await db.update(changesets).set({ status: 'in_review' }).where(eq(changesets.id, changesetId));
}

/**
 * Publisher OR the changeset's own author (403 for anyone else; 401 first
 * for no session). `in_review` → `draft`; 409 if the changeset isn't
 * currently in review.
 */
export async function returnToDraft(db: Db, session: Session | null, changesetId: number): Promise<void> {
  const actor = requireSession(session);
  const changeset = await loadChangeset(db, changesetId);

  if (changeset.author !== actor.email) {
    // Not the author: must be publisher-or-higher — reuses the same rank
    // guard `publish` itself uses, rather than re-deriving `ROLE_RANK`
    // comparisons here (`guards.ts`'s `ROLE_RANK` is module-private).
    requireRole(session, 'publisher');
  }
  if (changeset.status !== 'in_review') {
    throw new HttpError(409, `Changeset ${changesetId} is not in review (status: ${changeset.status}).`);
  }

  await db.update(changesets).set({ status: 'draft' }).where(eq(changesets.id, changesetId));
}

export interface PublishActionDeps {
  purge: PurgeClient;
  /** Injectable clock (tests only); forwarded to `publishChangeset`. */
  now?: () => Date;
}

export type PublishActionResult =
  | { blocked: true; findings: Finding[] }
  | { blocked: false; contentVersion: number; etag: string; warnings: Finding[] };

/**
 * Publisher-only (403 for any lower role, 401 for no session);
 * `changeset.status` must be `in_review` (409 otherwise — this is the one
 * status check `publishChangeset` itself has no concept of at all). Runs
 * `validateChangeset` fresh; ANY `block`-severity finding aborts with
 * `{ blocked: true, findings }` and NOTHING is published — `publishChangeset`
 * is never even called, so there is no transaction to roll back and no purge
 * to have fired. A clean changeset (no blockers, `warn`s allowed) calls
 * `publishChangeset` with `applyPatches: applyChangesetPatches`, so this
 * publish's patches are applied atomically with the rest of that
 * transaction (materialize, the `publishes` insert, the changeset's
 * `published` status, the audit row) — see `publish.ts`/`apply-patches.ts`
 * and `test/publish.test.ts`'s "PublishDeps.applyPatches" suite for the
 * one-transaction proof.
 */
export async function publish(
  db: Db,
  session: Session | null,
  changesetId: number,
  deps: PublishActionDeps,
): Promise<PublishActionResult> {
  requireRole(session, 'publisher');
  const changeset = await loadChangeset(db, changesetId);

  if (changeset.status !== 'in_review') {
    throw new HttpError(409, `Changeset ${changesetId} is not in review (status: ${changeset.status}).`);
  }

  const findings = await validateChangeset(db, changesetId);
  if (findings.some((finding) => finding.severity === 'block')) {
    return { blocked: true, findings };
  }

  const publishDeps: PublishDeps = {
    purge: deps.purge,
    applyPatches: applyChangesetPatches,
    ...(deps.now ? { now: deps.now } : {}),
  };
  const { contentVersion, etag } = await publishChangeset(db, session, changesetId, publishDeps);

  return {
    blocked: false,
    contentVersion,
    etag,
    warnings: findings.filter((finding) => finding.severity === 'warn'),
  };
}
