import { revalidatePath } from 'next/cache';
import { profiles } from '../../../drizzle/schema';
import type { Db } from '../db';
import { getDefaultDb } from '../default-db';
import { requireRole } from '../guards';
import { ROLES } from '../roles';
import { getSession } from '../session';
import type { Session } from '../session';

/**
 * E1: admin-only profile management (plan Task E1 interfaces — "admin
 * list/update roles"). Only `updateProfileRoleAction` is a real Next.js
 * Server Action (`'use server'` at the function level, not the file level —
 * `listProfiles`/`setProfileRole` take a `Db`/`Session`, which aren't
 * serializable across the client/server boundary Next enforces for actions,
 * and are never meant to be called from a Client Component anyway; they're
 * the DI seam `test/actions/profiles.test.ts` uses to exercise this against
 * a real PGlite `Db` without booting Auth.js or Next's server-action RPC
 * machinery at all).
 */

export interface ProfileRow {
  userId: string;
  role: Session['role'];
}

function isRole(value: unknown): value is Session['role'] {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/** Admin-only: every `profiles` row, ordered by userId. Throws (via `requireRole`) 401/403 for a non-admin session. */
export async function listProfiles(db: Db, session: Session | null): Promise<ProfileRow[]> {
  requireRole(session, 'admin');
  return db.select().from(profiles).orderBy(profiles.userId);
}

/** Admin-only: upserts `userId`'s role (create-or-update — there's no separate "create profile" flow). Throws (via `requireRole`) 401/403 for a non-admin session. */
export async function setProfileRole(
  db: Db,
  session: Session | null,
  userId: string,
  role: Session['role'],
): Promise<void> {
  requireRole(session, 'admin');
  const normalized = userId.trim().toLowerCase();
  await db
    .insert(profiles)
    .values({ userId: normalized, role })
    .onConflictDoUpdate({ target: profiles.userId, set: { role } });
}

/** Real, `DATABASE_URL`-backed entry point `app/(cms)/admin/profiles/page.tsx` renders from. */
export async function listProfilesForCurrentSession(): Promise<ProfileRow[]> {
  const session = await getSession();
  return listProfiles(getDefaultDb(), session);
}

/**
 * The actual Server Action bound to the profiles page's `<form
 * action={updateProfileRoleAction}>`. `'use server'` is scoped to this one
 * function (not the whole file — see module docstring).
 */
export async function updateProfileRoleAction(formData: FormData): Promise<void> {
  'use server';

  const session = await getSession();
  const userId = String(formData.get('userId') ?? '');
  const role = formData.get('role');
  if (!isRole(role)) {
    throw new Error(`Invalid role: ${String(role)}`);
  }

  await setProfileRole(getDefaultDb(), session, userId, role);
  revalidatePath('/admin/profiles');
}
