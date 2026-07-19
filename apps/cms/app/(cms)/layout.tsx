import type { ReactNode } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { signOut } from '../../src/server/auth';
import { getSession } from '../../src/server/session';

// Every route in this group reads the request's session (cookies) and, via
// `resolveRole`, the database — never static, so `next build`'s static
// prerendering must never attempt it. Set on the layout so it applies to
// the whole `(cms)` subtree (`/categories`, `/admin/profiles`, ...).
export const dynamic = 'force-dynamic';

async function signOutAction(): Promise<void> {
  'use server';
  await signOut({ redirectTo: '/login' });
}

/**
 * Every route under this group requires a session — the E1 "session gate"
 * (plan Task E1 interfaces: "`(cms)` requires session"). Role-specific
 * gating for individual routes (e.g. `/admin/*` requiring admin) happens
 * inside each of those pages, not here, since "no session" and "wrong role"
 * need different treatment (redirect to `/login` vs. an in-page 403).
 */
export default async function CmsLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  // `!session.sso` mirrors `guards.ts`'s `requireSession` — a session that
  // exists but wasn't SSO-issued (e.g. a stale dev-login cookie replayed
  // after `AUTH_DEV_LOGIN` flips off) is "not authenticated" here too.
  if (!session || !session.sso) {
    redirect('/login');
  }

  return (
    <div className="wf-shell">
      <header className="wf-header">
        <span className="wf-header-title">Wordfall CMS</span>
        <nav className="wf-nav">
          <Link className="wf-nav-link" href="/categories">
            Categories
          </Link>
          {session.role === 'publisher' || session.role === 'admin' ? (
            <Link className="wf-nav-link" href="/review">
              Review
            </Link>
          ) : null}
          {session.role === 'publisher' || session.role === 'admin' ? (
            <Link className="wf-nav-link" href="/audit">
              Audit log
            </Link>
          ) : null}
          {session.role === 'admin' ? (
            <Link className="wf-nav-link" href="/admin/profiles">
              Profiles
            </Link>
          ) : null}
          <span>
            {session.email} · {session.role}
          </span>
          <form action={signOutAction}>
            <button type="submit" className="wf-button-secondary">
              Sign out
            </button>
          </form>
        </nav>
      </header>
      <main className="wf-main">{children}</main>
    </div>
  );
}
