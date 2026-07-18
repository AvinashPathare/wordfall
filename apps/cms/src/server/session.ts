import { auth } from './auth';
import { getDefaultDb } from './default-db';
import type { Db } from './db';
import { resolveRole } from './roles';

/**
 * Authenticated CMS user. `sso` distinguishes an SSO-issued session (the
 * only kind `requireSession` accepts) from any other session shape a future
 * auth provider might produce.
 */
export interface Session {
  userId: string;
  email: string;
  role: 'editor' | 'publisher' | 'admin';
  sso: boolean;
}

/**
 * `true` for a Google sign-in (always SSO). For a dev-login ("credentials")
 * sign-in, `true` ONLY while the dev gate (`AUTH_DEV_LOGIN=1 && NODE_ENV !==
 * 'production'`) is active right now — re-checked here rather than trusted
 * from the token's `provider: 'credentials'` value alone, so a JWT that
 * outlives a `NODE_ENV`/`AUTH_DEV_LOGIN` flip (e.g. a stale dev cookie
 * replayed against a misconfigured prod deployment) can never satisfy
 * `requireSession`'s `sso` check in production. See `auth.ts`'s module
 * docstring for the fuller rationale.
 */
function computeSso(provider: string | undefined): boolean {
  if (provider === 'google') return true;
  if (provider === 'credentials') {
    return process.env.AUTH_DEV_LOGIN === '1' && process.env.NODE_ENV !== 'production';
  }
  return false;
}

/**
 * Maps the current Auth.js session (via the injected `db`) to a CMS
 * `Session`. Role resolution is DB-backed and re-run on every call — never
 * read off the JWT itself (plan Global Constraint: "Session.role must come
 * from profiles ... NEVER from the JWT alone for authorization decisions").
 * Re-querying `resolveRole` per call instead of caching it in the token is
 * an intentional trade: it makes a role change (or an admin revoking access
 * entirely) take effect on a user's very next request, and at CMS scale
 * (a handful of editors, not a consumer app) the extra query per request is
 * cheap enough not to matter.
 *
 * Returns `null` — meaning "no session" as far as `requireSession`/
 * `requireRole` are concerned — both when Auth.js reports no signed-in user
 * AND when a signed-in user has no resolvable role (no `profiles` row, not
 * in `ADMIN_EMAILS`). An authenticated-but-unauthorized user is treated as
 * having no session at all: there is nothing a CMS role-gated route could
 * meaningfully show someone with zero roles, so this collapses "authenticated
 * but roleless" and "not authenticated" into the same fail-closed outcome
 * every guard already handles.
 *
 * Exported (rather than only the zero-arg `getSession`) so tests can mock
 * `auth()` — the only external boundary — and inject a real (e.g. PGlite)
 * `Db`, without needing `DATABASE_URL` or a running Auth.js instance.
 */
export async function buildSession(db: Db): Promise<Session | null> {
  const authSession = await auth();
  const email = authSession?.user?.email;
  if (!email) {
    return null;
  }

  const role = await resolveRole(db, email);
  if (!role) {
    return null;
  }

  const provider = authSession.provider;
  const userId = authSession.user?.id ?? email;

  return { userId, email, role, sso: computeSso(provider) };
}

/** Resolves the current request's session — the real, `DATABASE_URL`-backed entry point every guarded route/layout/action calls. */
export async function getSession(): Promise<Session | null> {
  return buildSession(getDefaultDb());
}
