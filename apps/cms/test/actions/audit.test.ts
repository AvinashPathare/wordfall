import { describe, expect, it } from 'vitest';
import { auditLog } from '../../drizzle/schema';
import { AUDIT_LOG_LIMIT, listAuditLog } from '../../src/server/actions/audit';
import type { Session } from '../../src/server/session';
import { createTestDb } from '../helpers/pglite';

function makeSession(overrides: Partial<Session> = {}): Session {
  return { userId: 'user-1', email: 'publisher@example.com', role: 'publisher', sso: true, ...overrides };
}

interface SeedRow {
  actor: string;
  action: string;
  entity: string;
  at: Date;
}

async function seed(db: Awaited<ReturnType<typeof createTestDb>>, rows: SeedRow[]): Promise<void> {
  await db.insert(auditLog).values(rows.map((row) => ({ ...row, before: null, after: null })));
}

describe('listAuditLog', () => {
  it('rejects a non-publisher (editor) session with 403', async () => {
    const db = await createTestDb();
    const editor = makeSession({ role: 'editor' });

    await expect(listAuditLog(db, editor)).rejects.toThrowError(expect.objectContaining({ status: 403 }));
  });

  it('rejects a null session with 401', async () => {
    const db = await createTestDb();

    await expect(listAuditLog(db, null)).rejects.toThrowError(expect.objectContaining({ status: 401 }));
  });

  it('an admin session (higher rank) succeeds too', async () => {
    const db = await createTestDb();
    const admin = makeSession({ role: 'admin' });

    await expect(listAuditLog(db, admin)).resolves.toEqual([]);
  });

  it('empty state: resolves to [] when the table has no rows', async () => {
    const db = await createTestDb();
    const publisher = makeSession();

    await expect(listAuditLog(db, publisher)).resolves.toEqual([]);
  });

  it('default ordering is newest first', async () => {
    const db = await createTestDb();
    await seed(db, [
      { actor: 'a@example.com', action: 'publish', entity: 'publishes:1', at: new Date('2026-07-01T00:00:00.000Z') },
      { actor: 'b@example.com', action: 'rollback', entity: 'publishes:2', at: new Date('2026-07-03T00:00:00.000Z') },
      { actor: 'c@example.com', action: 'publish', entity: 'publishes:3', at: new Date('2026-07-02T00:00:00.000Z') },
    ]);
    const publisher = makeSession();

    const rows = await listAuditLog(db, publisher);

    expect(rows.map((row) => row.actor)).toEqual(['b@example.com', 'c@example.com', 'a@example.com']);
  });

  it('filters narrow results: actor is a case-insensitive partial match', async () => {
    const db = await createTestDb();
    await seed(db, [
      { actor: 'Editor@Example.com', action: 'publish', entity: 'publishes:1', at: new Date('2026-07-01T00:00:00.000Z') },
      { actor: 'other@example.com', action: 'publish', entity: 'publishes:2', at: new Date('2026-07-02T00:00:00.000Z') },
    ]);
    const publisher = makeSession();

    const rows = await listAuditLog(db, publisher, { actor: 'editor' });

    expect(rows).toHaveLength(1);
    expect(rows[0]?.actor).toBe('Editor@Example.com');
  });

  it('filters narrow results: action is an exact match', async () => {
    const db = await createTestDb();
    await seed(db, [
      { actor: 'a@example.com', action: 'publish', entity: 'publishes:1', at: new Date('2026-07-01T00:00:00.000Z') },
      { actor: 'a@example.com', action: 'rollback', entity: 'publishes:2', at: new Date('2026-07-02T00:00:00.000Z') },
      {
        actor: 'a@example.com',
        action: 'profanity-override',
        entity: 'changeset:1:profanity-override:word-1',
        at: new Date('2026-07-03T00:00:00.000Z'),
      },
    ]);
    const publisher = makeSession();

    const rows = await listAuditLog(db, publisher, { action: 'rollback' });

    expect(rows).toHaveLength(1);
    expect(rows[0]?.action).toBe('rollback');
  });

  it('filters narrow results: date range is inclusive on both ends', async () => {
    const db = await createTestDb();
    await seed(db, [
      { actor: 'a@example.com', action: 'publish', entity: 'publishes:1', at: new Date('2026-07-01T00:00:00.000Z') },
      { actor: 'a@example.com', action: 'publish', entity: 'publishes:2', at: new Date('2026-07-05T12:00:00.000Z') },
      { actor: 'a@example.com', action: 'publish', entity: 'publishes:3', at: new Date('2026-07-10T00:00:00.000Z') },
    ]);
    const publisher = makeSession();

    const rows = await listAuditLog(db, publisher, { from: '2026-07-02', to: '2026-07-09' });

    expect(rows).toHaveLength(1);
    expect(rows[0]?.entity).toBe('publishes:2');
  });

  it('a from/to date filter on the same day still includes entries stamped anywhere on that day', async () => {
    const db = await createTestDb();
    await seed(db, [
      { actor: 'a@example.com', action: 'publish', entity: 'publishes:1', at: new Date('2026-07-05T00:00:00.000Z') },
      { actor: 'a@example.com', action: 'publish', entity: 'publishes:2', at: new Date('2026-07-05T23:59:59.000Z') },
    ]);
    const publisher = makeSession();

    const rows = await listAuditLog(db, publisher, { from: '2026-07-05', to: '2026-07-05' });

    expect(rows).toHaveLength(2);
  });

  it('combined filters compose (AND, not OR)', async () => {
    const db = await createTestDb();
    await seed(db, [
      { actor: 'a@example.com', action: 'publish', entity: 'publishes:1', at: new Date('2026-07-01T00:00:00.000Z') },
      { actor: 'a@example.com', action: 'rollback', entity: 'publishes:2', at: new Date('2026-07-01T00:00:00.000Z') },
      { actor: 'b@example.com', action: 'publish', entity: 'publishes:3', at: new Date('2026-07-01T00:00:00.000Z') },
    ]);
    const publisher = makeSession();

    const rows = await listAuditLog(db, publisher, { actor: 'a@example.com', action: 'publish' });

    expect(rows).toHaveLength(1);
    expect(rows[0]?.entity).toBe('publishes:1');
  });

  it('blank/whitespace-only filters are treated as "no filter"', async () => {
    const db = await createTestDb();
    await seed(db, [{ actor: 'a@example.com', action: 'publish', entity: 'publishes:1', at: new Date('2026-07-01T00:00:00.000Z') }]);
    const publisher = makeSession();

    const rows = await listAuditLog(db, publisher, { actor: '  ', action: '' });

    expect(rows).toHaveLength(1);
  });

  it('caps results at AUDIT_LOG_LIMIT (recent-N cap, no pagination), newest kept', async () => {
    const db = await createTestDb();
    const total = AUDIT_LOG_LIMIT + 5;
    const rows: SeedRow[] = Array.from({ length: total }, (_, index) => ({
      actor: 'a@example.com',
      action: 'publish',
      entity: `publishes:${index}`,
      at: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
    }));
    await seed(db, rows);
    const publisher = makeSession();

    const result = await listAuditLog(db, publisher);

    expect(result).toHaveLength(AUDIT_LOG_LIMIT);
    // Newest-first, so the kept rows are the last AUDIT_LOG_LIMIT seeded (highest index).
    expect(result[0]?.entity).toBe(`publishes:${total - 1}`);
    expect(result[result.length - 1]?.entity).toBe(`publishes:${total - AUDIT_LOG_LIMIT}`);
  });
});
