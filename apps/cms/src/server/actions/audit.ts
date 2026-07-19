import { and, desc, eq, gte, ilike, lte, type SQL } from 'drizzle-orm';
import { auditLog } from '../../../drizzle/schema';
import type { Db } from '../db';
import { getDefaultDb } from '../default-db';
import { requireRole } from '../guards';
import { getSession } from '../session';
import type { Session } from '../session';

/**
 * E8: the audit log screen's read path (plan Task E8 interfaces —
 * "filterable audit table", F-CMS-07). This module only READS `audit_log`;
 * every write into that table already exists (`publish.ts`'s `publish`/
 * `after`-`entity`, `rollbackTo`'s `before`/`after`, and
 * `validate-changeset.ts`'s `overrideProfanity`) and stays exactly as-is —
 * this workstream adds no new write path and no schema change.
 *
 * Gated at `publisher` (not `admin`): the audit trail is an extension of the
 * same oversight duties `/review` already gates at `publisher` (every row
 * here is the direct result of a publish, a rollback, or a profanity
 * override an editor asked a publisher to accept) — an editor doesn't need
 * to see the org-wide history to do their own job, but doesn't need
 * `admin`'s user-role-management privileges either. `requireRole`'s rank
 * order (editor < publisher < admin) means admin still sees everything.
 */

export interface AuditLogRow {
  id: number;
  actor: string;
  action: string;
  entity: string;
  before: unknown;
  after: unknown;
  at: Date;
}

/**
 * Raw (unparsed) filter values, exactly as they arrive from a query string —
 * `page.tsx` passes `searchParams` straight through. Each field is
 * `?: string | undefined` (not just `?: string`) so an explicit
 * `{ actor: params.actor }` — where `params.actor` is itself `string |
 * undefined`, since Next's `searchParams` omits absent keys entirely —
 * type-checks under this package's `exactOptionalPropertyTypes: true`
 * without the page needing to hand-build a filtered object first.
 */
export interface AuditLogFilters {
  /** Case-insensitive partial match against `actor`. */
  actor?: string | undefined;
  /** Exact match against `action`. */
  action?: string | undefined;
  /** Inclusive lower bound, `YYYY-MM-DD` (local calendar day, taken as UTC midnight). */
  from?: string | undefined;
  /** Inclusive upper bound, `YYYY-MM-DD` (local calendar day, taken as UTC 23:59:59.999). */
  to?: string | undefined;
}

/**
 * Recent-N cap, not pagination: no other screen in this app paginates
 * (`/admin/profiles` and `/review` both render their full result set), so
 * adding a pagination convention just for this screen would be the one-off
 * this codebase's "lean, no over-engineering" constraint warns against.
 * 200 rows comfortably covers a CMS this size's recent activity in one page
 * without risking an unbounded table scan turning into an unbounded HTML
 * table.
 */
export const AUDIT_LOG_LIMIT = 200;

function trimmedOrUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

/** Parses a `YYYY-MM-DD` filter boundary into the UTC instant at the start (`endOfDay: false`) or end (`endOfDay: true`) of that calendar day. Invalid/blank input is silently ignored (a malformed query param narrows to "no filter", never a 500). */
function parseDateBoundary(value: string | undefined, endOfDay: boolean): Date | undefined {
  const trimmed = trimmedOrUndefined(value);
  if (!trimmed) {
    return undefined;
  }
  const iso = `${trimmed}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function buildConditions(filters: AuditLogFilters): SQL[] {
  const conditions: SQL[] = [];

  const actor = trimmedOrUndefined(filters.actor);
  if (actor) {
    conditions.push(ilike(auditLog.actor, `%${actor}%`));
  }

  const action = trimmedOrUndefined(filters.action);
  if (action) {
    conditions.push(eq(auditLog.action, action));
  }

  const from = parseDateBoundary(filters.from, false);
  if (from) {
    conditions.push(gte(auditLog.at, from));
  }

  const to = parseDateBoundary(filters.to, true);
  if (to) {
    conditions.push(lte(auditLog.at, to));
  }

  return conditions;
}

/**
 * Admin-or-publisher: every `audit_log` row matching `filters`, newest first
 * (ties broken by `id` descending, since two rows can share the same `at`
 * millisecond), capped at `AUDIT_LOG_LIMIT`. Throws (via `requireRole`)
 * 401/403 for a sub-`publisher` session.
 */
export async function listAuditLog(db: Db, session: Session | null, filters: AuditLogFilters = {}): Promise<AuditLogRow[]> {
  requireRole(session, 'publisher');

  const conditions = buildConditions(filters);
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  return db
    .select()
    .from(auditLog)
    .where(whereClause)
    .orderBy(desc(auditLog.at), desc(auditLog.id))
    .limit(AUDIT_LOG_LIMIT);
}

/** Real, `DATABASE_URL`-backed entry point `app/(cms)/audit/page.tsx` renders from. */
export async function listAuditLogForCurrentSession(filters: AuditLogFilters = {}): Promise<AuditLogRow[]> {
  const session = await getSession();
  return listAuditLog(getDefaultDb(), session, filters);
}
