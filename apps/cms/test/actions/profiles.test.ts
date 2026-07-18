import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { profiles } from '../../drizzle/schema';
import { listProfiles, setProfileRole } from '../../src/server/actions/profiles';
import type { Session } from '../../src/server/session';
import { createTestDb } from '../helpers/pglite';

function makeSession(overrides: Partial<Session> = {}): Session {
  return { userId: 'user-1', email: 'admin@example.com', role: 'admin', sso: true, ...overrides };
}

describe('profiles actions', () => {
  describe('listProfiles', () => {
    it('rejects a non-admin session with 403', async () => {
      const db = await createTestDb();
      const editor = makeSession({ role: 'editor' });

      await expect(listProfiles(db, editor)).rejects.toThrowError(expect.objectContaining({ status: 403 }));
    });

    it('rejects a null session with 401', async () => {
      const db = await createTestDb();

      await expect(listProfiles(db, null)).rejects.toThrowError(expect.objectContaining({ status: 401 }));
    });

    it('returns every profiles row, ordered by userId, for an admin session', async () => {
      const db = await createTestDb();
      await db.insert(profiles).values([
        { userId: 'zed@example.com', role: 'editor' },
        { userId: 'amy@example.com', role: 'publisher' },
      ]);
      const admin = makeSession();

      await expect(listProfiles(db, admin)).resolves.toEqual([
        { userId: 'amy@example.com', role: 'publisher' },
        { userId: 'zed@example.com', role: 'editor' },
      ]);
    });
  });

  describe('setProfileRole', () => {
    it('rejects a non-admin session with 403 and persists nothing', async () => {
      const db = await createTestDb();
      const publisher = makeSession({ role: 'publisher' });

      await expect(setProfileRole(db, publisher, 'someone@example.com', 'admin')).rejects.toThrowError(
        expect.objectContaining({ status: 403 }),
      );
      expect(await db.select().from(profiles)).toHaveLength(0);
    });

    it('creates a new profiles row when none exists yet (an admin session)', async () => {
      const db = await createTestDb();
      const admin = makeSession();

      await setProfileRole(db, admin, 'New.Editor@Example.com', 'editor');

      const [row] = await db.select().from(profiles).where(eq(profiles.userId, 'new.editor@example.com'));
      expect(row).toEqual({ userId: 'new.editor@example.com', role: 'editor' });
    });

    it('updates (persists) an existing profiles row rather than duplicating it', async () => {
      const db = await createTestDb();
      await db.insert(profiles).values({ userId: 'editor@example.com', role: 'editor' });
      const admin = makeSession();

      await setProfileRole(db, admin, 'editor@example.com', 'publisher');

      const rows = await db.select().from(profiles).where(eq(profiles.userId, 'editor@example.com'));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toEqual({ userId: 'editor@example.com', role: 'publisher' });
    });
  });
});
