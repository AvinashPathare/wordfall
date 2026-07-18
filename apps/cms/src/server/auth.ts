import NextAuth from 'next-auth';
import type { NextAuthConfig } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import Google from 'next-auth/providers/google';
import type { JWT } from 'next-auth/jwt';
import { profiles } from '../../drizzle/schema';
import { getDefaultDb } from './default-db';
import { ROLES } from './roles';
import type { Session } from './session';

/**
 * Auth.js v5 shell (plan Task E1). Two providers, both gated so the gating
 * itself is unit-testable (`test/auth-providers.test.ts`) without booting
 * Auth.js:
 *
 *  - Google: only when `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET` are both set
 *    (CP3 stakeholder checkpoint provisions these; absent locally/in CI).
 *  - Credentials ("dev login", email + role select — built by our own
 *    `app/login/page.tsx` form, not Auth.js's default sign-in UI): only when
 *    `AUTH_DEV_LOGIN === '1' && NODE_ENV !== 'production'`. This is the ONLY
 *    way to gain a CMS session without a real Google account, so the gate is
 *    load-bearing — `test/auth-providers.test.ts` asserts a production env
 *    excludes it even if `AUTH_DEV_LOGIN=1` leaks into that environment by
 *    mistake.
 *
 * `sso` (see `guards.ts`'s `requireSession`, which rejects any session with
 * `sso: false`) is `true` for Google unconditionally, and for dev login ONLY
 * while the same env gate above is active — `session.ts`'s `buildSession`
 * re-checks that gate itself at read time (not just trusting a `provider:
 * 'credentials'` value already baked into a JWT) specifically so a JWT that
 * happens to survive past a `NODE_ENV`/`AUTH_DEV_LOGIN` flip (e.g. a stale
 * cookie from a dev environment reused against a misconfigured prod one)
 * can never grant `sso: true` in production. See `session.ts` for that
 * check.
 *
 * Provider identity note: `Google(...)`/`Credentials(...)` return a raw
 * factory object whose top-level `.id`/`.name` are always this library's
 * static defaults ('google'/'Google', 'credentials'/'Credentials') —  a
 * custom `id`/`name` you pass is stashed on `.options` and only merged in by
 * `NextAuth()` itself once the config is wired up. We never need a custom id
 * here (there's at most one provider of each `.type`), so we don't pass one;
 * `.type` (`'oidc'` vs `'credentials'`) is what both the unit tests and
 * `account.provider` (in the `jwt` callback below) key off.
 */

// Module augmentation: both the JWT (persisted between requests) and the
// derived `Session` Auth.js hands back from `auth()` carry which provider
// signed the user in, alongside Auth.js's own built-in fields — `session.ts`
// reads `.provider` off the `auth()` result to compute `sso` (see its
// docstring). Declared here, next to the `jwt`/`session` callbacks that
// populate it, rather than a separate ambient `.d.ts` file.
declare module 'next-auth' {
  interface Session {
    provider?: string;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    provider?: string;
  }
}

/** The subset of `process.env` provider gating depends on — kept narrow and explicit so `buildProviders` stays a pure function callers can test with plain object literals. */
export interface AuthEnv {
  NODE_ENV?: string | undefined;
  AUTH_DEV_LOGIN?: string | undefined;
  AUTH_GOOGLE_ID?: string | undefined;
  AUTH_GOOGLE_SECRET?: string | undefined;
}

/** `AUTH_DEV_LOGIN=1` outside production — the ONE gate for the dev credentials provider, checked both at provider-build time and again inside `authorize` (belt and suspenders: `authorize` runs per sign-in attempt, not just once at boot). */
export function isDevLoginEnabled(env: AuthEnv): boolean {
  return env.AUTH_DEV_LOGIN === '1' && env.NODE_ENV !== 'production';
}

/**
 * Google is wired only once both halves of the OAuth client credential are
 * present. A type predicate (not a plain `boolean`) so the `if
 * (isGoogleConfigured(env))` check in `buildProviders` below also narrows
 * `env.AUTH_GOOGLE_ID`/`env.AUTH_GOOGLE_SECRET` from `string | undefined` to
 * `string` — required under `exactOptionalPropertyTypes` to pass them to
 * `Google(...)`'s config, which declares both as required strings.
 */
export function isGoogleConfigured(
  env: AuthEnv,
): env is AuthEnv & { AUTH_GOOGLE_ID: string; AUTH_GOOGLE_SECRET: string } {
  return Boolean(env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET);
}

const ROLE_SET: ReadonlySet<string> = new Set(ROLES);

function isRole(value: unknown): value is Session['role'] {
  return typeof value === 'string' && ROLE_SET.has(value);
}

/**
 * The concrete (non-function-form) return types of the two provider
 * factories we use — narrower than the library's own `Provider` union
 * (which also includes a callable/lazy form some third-party providers use).
 * Narrower here means `.type`'s literal ('oidc' | 'credentials') stays
 * visible to callers like `test/auth-providers.test.ts`, instead of widening
 * to `Provider`'s union where `.type` isn't guaranteed to exist at all.
 */
type AuthProvider = ReturnType<typeof Google> | ReturnType<typeof Credentials>;

/**
 * Pure provider-list builder — no Auth.js, no DB, no I/O beyond what's
 * already in `env` (`authorize` below is a closure that only touches the DB
 * once actually invoked at sign-in time, never while just constructing this
 * list) — so `test/auth-providers.test.ts` can call it directly with plain
 * object literals and assert exactly which providers a given env produces.
 */
export function buildProviders(env: AuthEnv): AuthProvider[] {
  const providers: AuthProvider[] = [];

  if (isGoogleConfigured(env)) {
    providers.push(Google({ clientId: env.AUTH_GOOGLE_ID, clientSecret: env.AUTH_GOOGLE_SECRET }));
  }

  if (isDevLoginEnabled(env)) {
    providers.push(
      Credentials({
        name: 'Dev Login',
        credentials: {
          email: { label: 'Email', type: 'email' },
          role: { label: 'Role', type: 'text' },
        },
        async authorize(credentials) {
          // Re-check the gate at call time, not just at provider-list-build
          // time (see the module docstring above) — defense in depth against
          // a long-lived process whose env changed since `buildProviders`
          // last ran (e.g. this provider was built once at boot but the
          // process env is later mutated, which should never happen in
          // practice but costs nothing to guard against here too).
          if (!isDevLoginEnabled(process.env as AuthEnv)) {
            return null;
          }

          const email = typeof credentials?.email === 'string' ? credentials.email.trim().toLowerCase() : '';
          const role = credentials?.role;
          if (!email || !isRole(role)) {
            return null;
          }

          const db = getDefaultDb();
          await db
            .insert(profiles)
            .values({ userId: email, role })
            .onConflictDoUpdate({ target: profiles.userId, set: { role } });

          return { id: email, email };
        },
      }),
    );
  }

  return providers;
}

const config: NextAuthConfig = {
  session: { strategy: 'jwt' },
  // No `AUTH_URL`/`NEXTAUTH_URL` is set for local dev or the Playwright
  // e2e harness (both use whatever port `next dev` picks); `trustHost: true`
  // tells Auth.js to trust the incoming request's Host header instead of
  // requiring that env var — safe here because this app is never deployed
  // behind an untrusted reverse proxy that could spoof it (Railway/Cloudflare
  // per the runbook terminate TLS and forward a trustworthy Host).
  trustHost: true,
  pages: { signIn: '/login' },
  providers: buildProviders(process.env as AuthEnv),
  callbacks: {
    // Stash which provider signed this token in, so `session.ts` can compute
    // `sso` without re-deriving it from scratch on every read.
    async jwt({ token, account }): Promise<JWT> {
      if (account) {
        token.provider = account.provider;
      }
      return token;
    },
    async session({ session, token }) {
      // `exactOptionalPropertyTypes` treats `token.provider`'s read type as
      // `string | undefined` (it's an optional field) but `session.provider`
      // (equally optional) may only ever be explicitly set to a `string` —
      // so this guards rather than assigning `undefined` through.
      if (token.provider) {
        session.provider = token.provider;
      }
      return session;
    },
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth(config);
