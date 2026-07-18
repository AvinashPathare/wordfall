import { boolean, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

/**
 * Content service database schema (Workstream D). §2 boundary: this file is
 * consumed only by `src/server/db.ts` (drizzle instance factory) and by
 * drizzle-kit (migration generation) — never imported by client code.
 */

export const categories = pgTable('categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  emoji: text('emoji').notNull(),
  color: text('color').notNull(),
  sortOrder: integer('sort_order').notNull(),
  enabled: boolean('enabled').notNull(),
  locale: text('locale').notNull(),
});

export const words = pgTable('words', {
  id: text('id').primaryKey(),
  categoryId: text('category_id')
    .notNull()
    .references(() => categories.id),
  text: text('text').notNull(),
  hint: text('hint').notNull(),
  difficulty: text('difficulty', { enum: ['easy', 'medium', 'hard'] }).notNull(),
  enabled: boolean('enabled').notNull(),
});

export const changesets = pgTable('changesets', {
  id: serial('id').primaryKey(),
  status: text('status', { enum: ['draft', 'in_review', 'published'] })
    .notNull()
    .default('draft'),
  author: text('author').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const changesetItems = pgTable(
  'changeset_items',
  {
    id: serial('id').primaryKey(),
    changesetId: integer('changeset_id')
      .notNull()
      .references(() => changesets.id),
    entity: text('entity').notNull(),
    entityId: text('entity_id').notNull(),
    patch: jsonb('patch').notNull(),
  },
  (table) => [
    // E2 review fix: `upsertPatch` (src/server/changesets.ts) is the ONLY
    // writer of this table across the whole workstream and targets this
    // exact triple via `onConflictDoUpdate` — a DB-level unique index (not
    // just the application-level delete-then-insert transaction it replaced)
    // is what actually closes the race between two concurrent writes for the
    // same (changeset, entity, entityId) (e.g. a double-click racing the
    // disabled-button commit, or two tabs), which could otherwise leave
    // duplicate rows with no deterministic "winner".
    uniqueIndex('changeset_items_changeset_entity_entity_id_idx').on(table.changesetId, table.entity, table.entityId),
  ],
);

export const publishes = pgTable('publishes', {
  // Plain integer PK, NOT `serial` (E0): `contentVersion` has always been
  // allocated explicitly by the application (`publishChangeset`/`rollbackTo`
  // compute it as `max(contentVersion) + 1` inside their own transaction,
  // because it's embedded in the materialized `payload`/`payloadBody`/
  // `payloadSha`/etag before the insert happens, and Postgres sequences are
  // NOT transactional — a `serial` default can silently desync from that
  // already-embedded value). A `serial` default here was therefore always a
  // trap for future code, never something this codebase relied on; dropping
  // it makes "contentVersion is always allocated by the application, never
  // the DB" an enforced invariant (see test/db.test.ts) instead of just a
  // comment.
  contentVersion: integer('content_version').primaryKey(),
  changesetId: integer('changeset_id').references(() => changesets.id),
  payload: jsonb('payload').notNull(),
  // Exact stable-serialized JSON text sha'd into `payloadSha` at publish time
  // (Task D3). Stored verbatim so `GET /v1/content` can serve it byte-for-byte
  // without re-serializing `payload` (which would risk drift from the sha).
  payloadBody: text('payload_body').notNull(),
  payloadSha: text('payload_sha').notNull(),
  publishedBy: text('published_by').notNull(),
  publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = pgTable('audit_log', {
  id: serial('id').primaryKey(),
  actor: text('actor').notNull(),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  before: jsonb('before'),
  after: jsonb('after'),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
});

export const profiles = pgTable('profiles', {
  userId: text('user_id').primaryKey(),
  role: text('role', { enum: ['editor', 'publisher', 'admin'] }).notNull(),
});
