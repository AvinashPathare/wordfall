import { describe, expect, it } from 'vitest';
import type { Session } from '../src/server/session';
import { requireRole, requireSession } from '../src/server/guards';

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    userId: 'user-1',
    email: 'editor@example.com',
    role: 'editor',
    sso: true,
    ...overrides,
  };
}

describe('requireSession', () => {
  it('rejects unauthenticated (null session) with 401', () => {
    expect(() => requireSession(null)).toThrowError(expect.objectContaining({ status: 401 }));
  });

  it('rejects non-SSO sessions with 401', () => {
    const session = makeSession({ sso: false });
    expect(() => requireSession(session)).toThrowError(expect.objectContaining({ status: 401 }));
  });
});

describe('requireRole', () => {
  it('editor cannot publish: requireRole(editor, "publisher") throws 403', () => {
    const session = makeSession({ role: 'editor' });
    expect(() => requireRole(session, 'publisher')).toThrowError(expect.objectContaining({ status: 403 }));
  });

  it('publisher passes requireRole publisher; admin passes everything', () => {
    const publisher = makeSession({ role: 'publisher' });
    expect(requireRole(publisher, 'publisher')).toBe(publisher);

    const admin = makeSession({ role: 'admin' });
    expect(requireRole(admin, 'editor')).toBe(admin);
    expect(requireRole(admin, 'publisher')).toBe(admin);
    expect(requireRole(admin, 'admin')).toBe(admin);
  });
});
