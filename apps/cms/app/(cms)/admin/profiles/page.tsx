import { listProfilesForCurrentSession, updateProfileRoleAction } from '../../../../src/server/actions/profiles';
import { HttpError, requireRole } from '../../../../src/server/guards';
import { ROLES } from '../../../../src/server/roles';
import { getSession } from '../../../../src/server/session';

/**
 * Admin-only screen (plan Task E1 interfaces: "role-gated layout groups:
 * ... `/admin/*` requires admin"). `(cms)/layout.tsx` already guarantees a
 * session exists here; this page additionally requires `admin` and renders
 * an in-page 403 (rather than redirecting) for any other role — the
 * `requireRole` call below is the SAME guard `listProfilesForCurrentSession`/
 * `updateProfileRoleAction` re-check server-side, so a non-admin can't
 * reach the data or the mutation even if this page-level check were ever
 * bypassed.
 */
export default async function ProfilesPage() {
  const session = await getSession();

  try {
    requireRole(session, 'admin');
  } catch (error) {
    if (error instanceof HttpError) {
      return (
        <div className="wf-card">
          <h1>{error.status} — Forbidden</h1>
          <p>{error.message}</p>
        </div>
      );
    }
    throw error;
  }

  const rows = await listProfilesForCurrentSession();

  return (
    <div>
      <h1>Profiles</h1>
      <p>Assign CMS roles. A profiles row always wins over the `ADMIN_EMAILS` bootstrap.</p>

      <table className="wf-table">
        <thead>
          <tr>
            <th>Email</th>
            <th>Role</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.userId}>
              <td>{row.userId}</td>
              <td>{row.role}</td>
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={2}>No profiles yet.</td>
            </tr>
          ) : null}
        </tbody>
      </table>

      <form action={updateProfileRoleAction} aria-label="Set profile role">
        <div className="wf-field">
          <label htmlFor="profile-user-id">Email</label>
          <input id="profile-user-id" name="userId" type="email" required />
        </div>
        <div className="wf-field">
          <label htmlFor="profile-role">Role</label>
          <select id="profile-role" name="role" defaultValue="editor" required>
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="wf-button">
          Save role
        </button>
      </form>
    </div>
  );
}
