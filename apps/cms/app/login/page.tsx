import { redirect } from 'next/navigation';
import { AuthError } from 'next-auth';
import { isDevLoginEnabled, isGoogleConfigured, signIn } from '../../src/server/auth';
import type { AuthEnv } from '../../src/server/auth';
import { ROLES } from '../../src/server/roles';
import { getSession } from '../../src/server/session';

/** Where a successful sign-in lands — E1 ships only this placeholder destination (E2 adds real editor screens). */
const CMS_HOME = '/categories';

// Reads the current session (cookies) to redirect an already-signed-in
// visitor away — never static, same reasoning as `(cms)/layout.tsx`.
export const dynamic = 'force-dynamic';

async function signInWithGoogle(): Promise<void> {
  'use server';
  await signIn('google', { redirectTo: CMS_HOME });
}

async function signInWithDevLogin(formData: FormData): Promise<void> {
  'use server';
  try {
    await signIn('credentials', {
      email: formData.get('email'),
      role: formData.get('role'),
      redirectTo: CMS_HOME,
    });
  } catch (error) {
    // `signIn`'s own success path throws Next.js's internal redirect signal
    // (expected — never caught here, since `AuthError` isn't its type); only
    // a genuine sign-in failure (bad/missing email or role — see
    // `auth.ts`'s `authorize`) reaches this branch.
    if (error instanceof AuthError) {
      redirect('/login?error=invalid-credentials');
    }
    throw error;
  }
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await getSession();
  if (session) {
    redirect(CMS_HOME);
  }

  const { error } = await searchParams;
  const env = process.env as AuthEnv;
  const googleConfigured = isGoogleConfigured(env);
  const devLoginEnabled = isDevLoginEnabled(env);

  return (
    <main className="wf-shell">
      <div className="wf-card">
        <h1>Wordfall CMS</h1>
        <p>Sign in to manage content.</p>

        {error ? <p className="wf-error" role="alert">Sign-in failed. Check the email and role and try again.</p> : null}

        {googleConfigured ? (
          <form action={signInWithGoogle}>
            <button type="submit" className="wf-button">
              Continue with Google
            </button>
          </form>
        ) : null}

        {devLoginEnabled ? (
          <form action={signInWithDevLogin} aria-label="Dev login" data-testid="dev-login-form">
            <div className="wf-field">
              <label htmlFor="dev-login-email">Email</label>
              <input id="dev-login-email" name="email" type="email" required />
            </div>
            <div className="wf-field">
              <label htmlFor="dev-login-role">Role</label>
              <select id="dev-login-role" name="role" defaultValue="editor" required>
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="wf-button">
              Dev sign in
            </button>
          </form>
        ) : null}

        {!googleConfigured && !devLoginEnabled ? (
          <p className="wf-error">No sign-in method is configured for this deployment.</p>
        ) : null}
      </div>
    </main>
  );
}
