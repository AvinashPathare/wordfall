import { afterEach, describe, expect, it, vi } from 'vitest';
import { profiles } from '../drizzle/schema';
import { createTestDb } from './helpers/pglite';

// Mock only the auth() boundary (per the E1 brief's mandated test) — `auth.ts`
// itself calls NextAuth(), which needs a real Next.js request context we
// don't have in a unit test, but `buildSession` (session.ts's testable seam)
// only ever calls the single exported `auth()` function to learn "who is
// signed in, via which provider" and does everything else (role resolution,
// sso computation) itself against a real `Db`. `vi.hoisted` is required so
// the mock factory (hoisted above imports by vitest) can reference `authMock`.
const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock('../src/server/auth', () => ({ auth: authMock }));

import { buildSession } from '../src/server/session';

describe('buildSession (getSession → Session mapping)', () => {
  afterEach(() => {
    authMock.mockReset();
    vi.unstubAllEnvs();
  });

  it('maps a Google auth() session to a Session with the profiles-resolved role and sso: true', async () => {
    const db = await createTestDb();
    await db.insert(profiles).values({ userId: 'editor@example.com', role: 'editor' });
    authMock.mockResolvedValue({
      user: { id: 'google-sub-123', email: 'editor@example.com' },
      provider: 'google',
    });

    await expect(buildSession(db)).resolves.toEqual({
      userId: 'google-sub-123',
      email: 'editor@example.com',
      role: 'editor',
      sso: true,
    });
  });

  it('sets sso: true for a dev-login (credentials) session only while the dev gate is active', async () => {
    const db = await createTestDb();
    await db.insert(profiles).values({ userId: 'dev@example.com', role: 'publisher' });
    authMock.mockResolvedValue({
      user: { id: 'dev@example.com', email: 'dev@example.com' },
      provider: 'credentials',
    });

    vi.stubEnv('AUTH_DEV_LOGIN', '1');
    vi.stubEnv('NODE_ENV', 'development');
    await expect(buildSession(db)).resolves.toEqual({
      userId: 'dev@example.com',
      email: 'dev@example.com',
      role: 'publisher',
      sso: true,
    });

    // Same stored JWT/session shape, but the dev gate is no longer active
    // (e.g. NODE_ENV flipped to production after the token was issued) — the
    // defensive re-check in session.ts must still deny sso, not trust the
    // provider name alone. See session.ts's docstring for why.
    vi.stubEnv('NODE_ENV', 'production');
    await expect(buildSession(db)).resolves.toEqual({
      userId: 'dev@example.com',
      email: 'dev@example.com',
      role: 'publisher',
      sso: false,
    });
  });

  it('returns null when auth() reports no session', async () => {
    const db = await createTestDb();
    authMock.mockResolvedValue(null);

    await expect(buildSession(db)).resolves.toBeNull();
  });

  it('returns null when no role can be resolved (no profiles row, not in ADMIN_EMAILS) — unauthorized user has no session for guard purposes', async () => {
    const db = await createTestDb();
    authMock.mockResolvedValue({ user: { id: 'x', email: 'nobody@example.com' }, provider: 'google' });
    vi.stubEnv('ADMIN_EMAILS', '');

    await expect(buildSession(db)).resolves.toBeNull();
  });
});
