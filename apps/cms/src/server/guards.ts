import type { Session } from './session';

/**
 * HTTP-status-bearing error. Route handlers catch this and translate
 * `status` into the actual response code; guard functions never touch the
 * HTTP layer directly.
 */
export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** Rank order for role comparisons: editor < publisher < admin. */
const ROLE_RANK: Record<Session['role'], number> = {
  editor: 0,
  publisher: 1,
  admin: 2,
};

/**
 * Asserts the request is authenticated via SSO. Throws 401 for a missing
 * session and for a session that exists but wasn't SSO-issued — both are
 * "not authenticated" as far as the CMS is concerned.
 */
export function requireSession(session: Session | null): Session {
  if (!session || !session.sso) {
    throw new HttpError(401, 'Authentication required.');
  }
  return session;
}

/**
 * Asserts the request is authenticated (401, via `requireSession`) and that
 * the session's role meets or exceeds `role` in rank (403 otherwise).
 */
export function requireRole(session: Session | null, role: Session['role']): Session {
  const authenticated = requireSession(session);

  if (ROLE_RANK[authenticated.role] < ROLE_RANK[role]) {
    throw new HttpError(403, `Requires role "${role}" or higher.`);
  }

  return authenticated;
}
