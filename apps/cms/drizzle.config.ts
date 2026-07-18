import type { Config } from 'drizzle-kit';

// DATABASE_URL is only ever a deployment env var (never committed); the
// fallback here is a local-dev default used solely by `drizzle-kit generate`,
// which does not connect to a database.
export default {
  schema: './drizzle/schema.ts',
  out: './drizzle/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgres://localhost/wordfall_dev',
  },
} satisfies Config;
