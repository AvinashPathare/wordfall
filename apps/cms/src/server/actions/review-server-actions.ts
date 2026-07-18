'use server';

import { revalidatePath } from 'next/cache';
import { getDefaultDb } from '../default-db';
import { HttpError } from '../guards';
import type { PurgeClient } from '../publish';
import { getSession } from '../session';
import { publish, returnToDraft, submitForReview } from './review';
import type { Finding } from '../validate-changeset';

/**
 * E6: the REAL Server Actions `app/(cms)/categories`'s "Submit for review"
 * button and `app/(cms)/review/[id]`'s "Return to draft"/"Publish" buttons
 * bind to — mirrors `category-server-actions.ts`/`word-server-actions.ts`
 * exactly (file-level `'use server'`, thin resolve-session/resolve-db/
 * revalidate wrappers around `review.ts`'s real, injectable, unit-tested
 * core functions; see those files' module docstrings for the full client/
 * server-bundle-boundary rationale, unchanged here).
 */

/**
 * No-op for now — CP1 owns the real Cloudflare purge client (same TODO the
 * canary routes' own `defaultPurge` carries; see
 * `app/api/canary/publish/route.ts`'s docstring for the full rationale).
 * TODO(CP1): replace with the real Cloudflare purge client.
 */
const defaultPurge: PurgeClient = async () => {};

/** Bound to the categories screen's "Submit for review" form. */
export async function submitForReviewAction(formData: FormData): Promise<void> {
  const session = await getSession();
  const changesetId = Number(formData.get('changesetId'));
  await submitForReview(getDefaultDb(), session, changesetId);
  revalidatePath('/categories');
  revalidatePath('/review');
}

/** Bound to the review-detail screen's "Return to draft" form. */
export async function returnToDraftAction(formData: FormData): Promise<void> {
  const session = await getSession();
  const changesetId = Number(formData.get('changesetId'));
  await returnToDraft(getDefaultDb(), session, changesetId);
  revalidatePath('/categories');
  revalidatePath('/review');
  revalidatePath(`/review/${changesetId}`);
}

/**
 * `publishAction`'s result shape — richer than `PublishActionResult`
 * (`review.ts`) because a Server Action bound via `useActionState` can't
 * throw across the client/server boundary the way a plain injectable
 * function can: every `HttpError` `publish` throws (401/403/404/409) is
 * caught here and turned into a `{ status: 'error' }` result instead, so the
 * review-detail screen can render it (rather than crash into Next's default
 * error boundary) — the 409 case (a second publish attempt on an
 * already-published changeset) is the one this shape exists to make visible
 * in the UI at all (plan Task E6 E2E: "second publish attempt on the same
 * changeset → 409 path surfaced in UI").
 */
export type PublishFormResult =
  | { status: 'idle' }
  | { status: 'blocked'; findings: Finding[] }
  | { status: 'success'; contentVersion: number; etag: string; warnings: Finding[] }
  | { status: 'error'; message: string; httpStatus: number };

/** Bound to the review-detail screen's "Publish" form via `useActionState` (hence the leading `prevState` param). */
export async function publishAction(_prevState: PublishFormResult, formData: FormData): Promise<PublishFormResult> {
  const session = await getSession();
  const changesetId = Number(formData.get('changesetId'));

  try {
    const result = await publish(getDefaultDb(), session, changesetId, { purge: defaultPurge });
    if (result.blocked) {
      return { status: 'blocked', findings: result.findings };
    }

    revalidatePath('/review');
    revalidatePath(`/review/${changesetId}`);
    revalidatePath('/categories');
    return { status: 'success', contentVersion: result.contentVersion, etag: result.etag, warnings: result.warnings };
  } catch (error) {
    if (error instanceof HttpError) {
      return { status: 'error', message: error.message, httpStatus: error.status };
    }
    throw error;
  }
}
