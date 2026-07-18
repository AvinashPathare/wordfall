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
 * Resolves the current request's session. Stubbed to always return `null`
 * until E1 wires in Auth.js — every caller downstream already goes through
 * `requireSession`/`requireRole`, so this stub currently makes every
 * guarded path 401 (fail-closed, not fail-open).
 */
export async function getSession(): Promise<Session | null> {
  return null;
}
