'use client';

import { useActionState } from 'react';
import { publishAction, returnToDraftAction } from '../../../../src/server/actions/review-server-actions';
import type { PublishFormResult } from '../../../../src/server/actions/review-server-actions';
import type { EntityDiff } from '../../../../src/server/review-diff';
import type { Finding } from '../../../../src/server/validate-changeset';

const INITIAL_STATE: PublishFormResult = { status: 'idle' };

const KIND_LABEL: Record<EntityDiff['kind'], string> = { new: 'New', changed: 'Changed', deleted: 'Deleted' };

interface ReviewDetailProps {
  changesetId: number;
  author: string;
  status: string;
  diffs: EntityDiff[];
  findings: Finding[];
  canPublish: boolean;
  canReturnToDraft: boolean;
}

function formatValue(value: unknown): string {
  if (value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

/**
 * Client shell for `/review/[id]`: the findings panel, the per-entity
 * field-level diff, and the "Return to draft"/"Publish" controls. The
 * publish button deliberately stays enabled after a successful publish
 * (rather than hiding/disabling itself once `state.status === 'success'`) —
 * a second click still reaches the real `publishAction` → `publish()`,
 * which re-reads the changeset's status FRESH from the DB every time and
 * 409s once it's no longer `in_review`; keeping the control live is what
 * lets that 409 path actually be reachable (and visibly surfaced, via
 * `state.status === 'error'`) from this same screen without a reload —
 * see plan Task E6's E2E: "second publish attempt on the same changeset →
 * 409 path surfaced in UI or action."
 */
export function ReviewDetail({
  changesetId,
  author,
  status,
  diffs,
  findings,
  canPublish,
  canReturnToDraft,
}: ReviewDetailProps) {
  const [state, formAction, pending] = useActionState(publishAction, INITIAL_STATE);

  const blockers = findings.filter((finding) => finding.severity === 'block');
  const warnings = findings.filter((finding) => finding.severity === 'warn');

  return (
    <div className="wf-review-detail">
      <h1>Changeset #{changesetId}</h1>
      <p className="wf-review-meta">
        Author: {author} · Status: {status}
      </p>

      <section className="wf-card wf-review-findings" aria-label="Findings">
        <h2>Findings</h2>
        {findings.length === 0 ? (
          <p className="wf-empty">No findings.</p>
        ) : (
          <ul>
            {findings.map((finding, index) => (
              <li
                key={index}
                className={`wf-finding wf-finding-${finding.severity}`}
                data-finding-severity={finding.severity}
                data-finding-rule={finding.rule}
                data-finding-entity-id={finding.entityId}
              >
                <strong>
                  {finding.entity}:{finding.entityId}
                </strong>{' '}
                — {finding.field}: {finding.message}
              </li>
            ))}
          </ul>
        )}
        {blockers.length > 0 ? (
          <p className="wf-error" role="alert">
            {blockers.length} blocking finding{blockers.length === 1 ? '' : 's'} — publishing is disabled until every
            one is resolved.
          </p>
        ) : null}
        {warnings.length > 0 ? <p className="wf-review-warn-count">{warnings.length} warning(s).</p> : null}
      </section>

      <section className="wf-review-diff" aria-label="Changes">
        <h2>Changes ({diffs.length})</h2>
        {diffs.length === 0 ? <p className="wf-empty">No changes in this changeset.</p> : null}
        {diffs.map((diff) => (
          <div
            key={`${diff.entity}-${diff.entityId}`}
            className={`wf-card wf-diff-entity wf-diff-${diff.kind}`}
            data-diff-entity={diff.entity}
            data-diff-kind={diff.kind}
            data-diff-id={diff.entityId}
          >
            <h3>
              {KIND_LABEL[diff.kind]} · {diff.entity} · {diff.entityId}
            </h3>
            <table className="wf-table">
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Before</th>
                  <th>After</th>
                </tr>
              </thead>
              <tbody>
                {diff.fields.map((field) => (
                  <tr key={field.field}>
                    <td>{field.field}</td>
                    <td>{formatValue(field.before)}</td>
                    <td>{formatValue(field.after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>

      <div className="wf-review-actions">
        {canReturnToDraft ? (
          <form action={returnToDraftAction}>
            <input type="hidden" name="changesetId" value={changesetId} />
            <button type="submit" className="wf-button-secondary">
              Return to draft
            </button>
          </form>
        ) : null}

        {canPublish ? (
          <form action={formAction} className="wf-review-publish">
            <input type="hidden" name="changesetId" value={changesetId} />
            <button type="submit" className="wf-button" disabled={pending || blockers.length > 0}>
              {pending ? 'Publishing…' : 'Publish'}
            </button>
          </form>
        ) : null}
      </div>

      {state.status === 'blocked' ? (
        <div className="wf-card wf-error" role="alert" data-publish-result="blocked">
          <p>
            {state.findings.length} blocking finding{state.findings.length === 1 ? '' : 's'} — nothing was published.
          </p>
        </div>
      ) : null}
      {state.status === 'success' ? (
        <div className="wf-card wf-import-success" role="status" data-publish-result="success">
          <p>Published as content version {state.contentVersion}.</p>
        </div>
      ) : null}
      {state.status === 'error' ? (
        <div
          className="wf-card wf-error"
          role="alert"
          data-publish-result="error"
          data-publish-http-status={state.httpStatus}
        >
          <p>{state.message}</p>
        </div>
      ) : null}
    </div>
  );
}
