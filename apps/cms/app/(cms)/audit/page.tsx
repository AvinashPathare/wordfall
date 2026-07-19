import type { AuditLogFilters } from '../../../src/server/actions/audit';
import { AUDIT_LOG_LIMIT, listAuditLogForCurrentSession } from '../../../src/server/actions/audit';
import { HttpError, requireRole } from '../../../src/server/guards';
import { getSession } from '../../../src/server/session';

/**
 * E8: the audit log screen (plan Task E8 interfaces — "filterable audit
 * table", F-CMS-07). Gated the same way `/review` gates its queue (in-page
 * 403, not a redirect — `(cms)/layout.tsx` already guarantees a session
 * exists; `requireRole` here is advisory for the page render only, and is
 * re-checked independently inside `listAuditLogForCurrentSession` →
 * `listAuditLog`).
 *
 * Filters live entirely in the URL (`?actor=...&action=...&from=...&to=...`)
 * via a plain `method="get"` form — no client component, no JS required:
 * submitting the form navigates to a new URL, which re-renders this server
 * component with the new `searchParams`. `before`/`after` are deliberately
 * NOT rendered here: a `publish` row's `after` is the ENTIRE content
 * snapshot (every category and word), which would make each row balloon the
 * page rather than help an auditor scan actor/action/entity/when at a
 * glance — `/review/[id]` is already the field-level diff viewer for that.
 */

const KNOWN_ACTIONS = ['publish', 'rollback', 'profanity-override'] as const;

interface AuditSearchParams {
  actor?: string;
  action?: string;
  from?: string;
  to?: string;
}

export default async function AuditLogPage({ searchParams }: { searchParams: Promise<AuditSearchParams> }) {
  const session = await getSession();

  try {
    requireRole(session, 'publisher');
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

  const params = await searchParams;
  const filters: AuditLogFilters = { actor: params.actor, action: params.action, from: params.from, to: params.to };
  const rows = await listAuditLogForCurrentSession(filters);
  const hasActiveFilter = Boolean(
    filters.actor?.trim() || filters.action?.trim() || filters.from?.trim() || filters.to?.trim(),
  );

  return (
    <div className="wf-audit-page">
      <h1>Audit log</h1>
      <p>
        Every publish, rollback, and profanity override, newest first. Showing up to the {AUDIT_LOG_LIMIT} most recent
        matching entries.
      </p>

      <form method="get" className="wf-audit-filters" aria-label="Filter audit log">
        <div className="wf-field">
          <label htmlFor="audit-actor">Actor</label>
          <input
            id="audit-actor"
            name="actor"
            type="text"
            defaultValue={params.actor ?? ''}
            placeholder="editor@example.com"
          />
        </div>
        <div className="wf-field">
          <label htmlFor="audit-action">Action</label>
          <select id="audit-action" name="action" defaultValue={params.action ?? ''}>
            <option value="">All actions</option>
            {KNOWN_ACTIONS.map((action) => (
              <option key={action} value={action}>
                {action}
              </option>
            ))}
          </select>
        </div>
        <div className="wf-field">
          <label htmlFor="audit-from">From</label>
          <input id="audit-from" name="from" type="date" defaultValue={params.from ?? ''} />
        </div>
        <div className="wf-field">
          <label htmlFor="audit-to">To</label>
          <input id="audit-to" name="to" type="date" defaultValue={params.to ?? ''} />
        </div>
        <button type="submit" className="wf-button">
          Filter
        </button>
        {hasActiveFilter ? (
          <a className="wf-button-secondary" href="/audit">
            Clear
          </a>
        ) : null}
      </form>

      {rows.length === 0 ? (
        <p className="wf-empty">
          {hasActiveFilter ? 'No audit entries match these filters.' : 'No audit activity yet.'}
        </p>
      ) : (
        <table className="wf-table">
          <thead>
            <tr>
              <th>When</th>
              <th>Actor</th>
              <th>Action</th>
              <th>Entity</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} data-audit-action={row.action}>
                <td>{row.at.toISOString()}</td>
                <td>{row.actor}</td>
                <td>{row.action}</td>
                <td>{row.entity}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
