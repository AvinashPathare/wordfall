import { afterEach, describe, expect, it, vi } from 'vitest';
import { profiles } from '../drizzle/schema';
import { resolveRole } from '../src/server/roles';
import { createTestDb } from './helpers/pglite';

/**
 * E1 mandated test: "resolveRole: profiles row wins; ADMIN_EMAILS fallback
 * grants admin; otherwise null." `profiles.userId` stores the user's
 * lowercased email (see roles.ts docstring for why there's no separate
 * email column) — every case here exercises that normalization too.
 */
describe('resolveRole', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('a profiles row wins even when the same email is also listed in ADMIN_EMAILS', async () => {
    const db = await createTestDb();
    await db.insert(profiles).values({ userId: 'editor@example.com', role: 'editor' });
    vi.stubEnv('ADMIN_EMAILS', 'editor@example.com');

    await expect(resolveRole(db, 'editor@example.com')).resolves.toBe('editor');
  });

  it('matches the profiles row case-insensitively', async () => {
    const db = await createTestDb();
    await db.insert(profiles).values({ userId: 'publisher@example.com', role: 'publisher' });

    await expect(resolveRole(db, 'Publisher@Example.com')).resolves.toBe('publisher');
  });

  it('falls back to ADMIN_EMAILS (comma-separated, case-insensitive, trimmed) when no profiles row exists', async () => {
    const db = await createTestDb();
    vi.stubEnv('ADMIN_EMAILS', ' Boss@Example.com , other@example.com ');

    await expect(resolveRole(db, 'boss@example.com')).resolves.toBe('admin');
    await expect(resolveRole(db, 'other@example.com')).resolves.toBe('admin');
  });

  it('resolves to null when neither a profiles row nor ADMIN_EMAILS match', async () => {
    const db = await createTestDb();
    vi.stubEnv('ADMIN_EMAILS', 'someone-else@example.com');

    await expect(resolveRole(db, 'nobody@example.com')).resolves.toBeNull();
  });

  it('resolves to null when ADMIN_EMAILS is unset and there is no profiles row', async () => {
    const db = await createTestDb();
    vi.stubEnv('ADMIN_EMAILS', '');

    await expect(resolveRole(db, 'nobody@example.com')).resolves.toBeNull();
  });
});
