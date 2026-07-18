import { eq } from 'drizzle-orm';
import { profiles } from '../../drizzle/schema';
import type { Db } from './db';
import type { Session } from './session';

/**
 * E1 (§ role resolution — plan Global Constraint "Role resolution from
 * `profiles` is the load-bearing authz step"). `profiles.userId` stores the
 * user's lowercased, trimmed email — there is no separate email column on
 * that table (see `drizzle/schema.ts`). This CMS's user population is small
 * and every provider (Google today, dev login in non-prod) authenticates by
 * email, so email doubles as the stable cross-provider identity key here;
 * a future provider-specific id (e.g. a Google `sub`) could be added as a
 * distinct column later without breaking this contract.
 */

/** Every role this schema recognizes, in ascending rank (mirrors `guards.ts`'s `ROLE_RANK`). */
export const ROLES = ['editor', 'publisher', 'admin'] as const satisfies readonly Session['role'][];

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Resolves `email`'s CMS role: a `profiles` row always wins over the
 * `ADMIN_EMAILS` bootstrap (so once an admin explicitly sets someone's role
 * in the profiles table, that's authoritative even if their email is also
 * still listed in `ADMIN_EMAILS`). With no profiles row, `ADMIN_EMAILS` (a
 * comma-separated, case-insensitive, whitespace-tolerant env var) grants
 * `admin` — the bootstrap path for standing up the very first admin before
 * any profiles rows exist. Otherwise resolves to `null`: this email has no
 * CMS access (see `session.ts` for how a `null` role becomes a `null`
 * session for guard purposes).
 */
export async function resolveRole(db: Db, email: string): Promise<Session['role'] | null> {
  const normalized = normalizeEmail(email);

  const [row] = await db.select().from(profiles).where(eq(profiles.userId, normalized));
  if (row) {
    return row.role;
  }

  const adminEmails = (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((candidate) => normalizeEmail(candidate))
    .filter((candidate) => candidate.length > 0);

  return adminEmails.includes(normalized) ? 'admin' : null;
}
